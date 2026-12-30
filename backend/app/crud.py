"""Generic, validated CRUD router factory used by most resources."""

from collections.abc import Callable
from datetime import date, datetime
from typing import Any

from fastapi import APIRouter, Depends, HTTPException, Request, Response, status
from pydantic import BaseModel
from sqlalchemy import Boolean, Date, DateTime, Float, Integer
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from .database import get_db
from .models import utcnow
from .cloud_auth import CloudUser, get_tenant_owner
from sqlalchemy import and_, or_, select


def _cast(column, raw: str) -> Any:
    coltype = column.type
    try:
        if isinstance(coltype, Boolean):
            return raw.lower() in {"1", "true", "yes"}
        if isinstance(coltype, Integer):
            return int(raw)
        if isinstance(coltype, Float):
            return float(raw)
        if isinstance(coltype, Date) and not isinstance(coltype, DateTime):
            return date.fromisoformat(raw)
        if isinstance(coltype, DateTime):
            return datetime.fromisoformat(raw.replace("Z", "+00:00")).replace(tzinfo=None)
    except ValueError as exc:
        raise HTTPException(status_code=422, detail=f"Invalid value for filter: {raw}") from exc
    return raw


def build_crud_router(
    *,
    path: str,
    model: type,
    create_schema: type[BaseModel],
    update_schema: type[BaseModel],
    read_schema: type[BaseModel],
    tag: str,
    order_by: Callable[[], Any] | None = None,
    filterable: list[str] | None = None,
    post_create: Callable[[Session, Any, dict], None] | None = None,
    post_update: Callable[[Session, Any, dict, dict], None] | None = None,
    pre_delete: Callable[[Session, Any], None] | None = None,
    response_model: type[BaseModel] | None = None,
    delete_status: int = 200,
) -> APIRouter:
    """Build list/create/get/update/delete routes for one table.

    post_update receives (db, obj, changes, old_values).
    """
    router = APIRouter(prefix=path, tags=[tag])
    out_schema = response_model or read_schema
    columns = model.__table__.columns
    allowed_filters = filterable if filterable is not None else [c.name for c in columns]

    def _tenant_query(db: Session, owner: CloudUser | None):
        query = db.query(model)
        if model.__name__ == "Exercise":
            if owner is None:
                return query.filter(model.owner_id.is_(None))
            return query.filter(or_(
                and_(model.is_custom.is_(False), model.owner_id.is_(None)),
                and_(model.is_custom.is_(True), model.owner_id == owner.id),
            ))
        if hasattr(model, "owner_id"):
            query = query.filter(model.owner_id == (owner.id if owner else None))
        elif owner is not None:
            raise HTTPException(status_code=503, detail="This resource is not tenant-ready.")
        return query

    def _validate_parent_ownership(db: Session, data: dict, owner: CloudUser | None) -> None:
        if owner is None:
            return
        for column in columns:
            if column.name not in data or data[column.name] is None:
                continue
            for foreign_key in column.foreign_keys:
                parent = foreign_key.column.table
                if "owner_id" not in parent.c:
                    continue
                parent_scope = (
                    or_(
                        and_(parent.c.is_custom.is_(False), parent.c.owner_id.is_(None)),
                        and_(parent.c.is_custom.is_(True), parent.c.owner_id == owner.id),
                    )
                    if parent.name == "exercises"
                    else parent.c.owner_id == owner.id
                )
                found = db.execute(
                    select(parent.c.id).where(parent.c.id == data[column.name], parent_scope)
                ).first()
                if found is None:
                    raise HTTPException(status_code=404, detail="Related record not found.")

    def _get_or_404(db: Session, item_id: int, owner: CloudUser | None):
        obj = _tenant_query(db, owner).filter(model.id == item_id).first()
        if obj is None:
            raise HTTPException(status_code=404, detail=f"{model.__name__} {item_id} not found")
        return obj

    @router.get("", response_model=list[out_schema])
    def list_items(request: Request, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
        query = _tenant_query(db, owner)
        for key, raw in request.query_params.multi_items():
            if key not in allowed_filters or key not in columns:
                continue
            query = query.filter(columns[key] == _cast(columns[key], raw))
        ordering = order_by() if order_by else [model.id.asc()]
        return query.order_by(*ordering).all()

    @router.get("/{item_id}", response_model=out_schema)
    def get_item(item_id: int, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
        return _get_or_404(db, item_id, owner)

    @router.post("", response_model=out_schema, status_code=status.HTTP_201_CREATED)
    def create_item(payload: create_schema, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):  # type: ignore[valid-type]
        data = payload.model_dump()
        if owner is not None and not hasattr(model, "owner_id"):
            raise HTTPException(status_code=403, detail="This resource is not writable in cloud mode.")
        _validate_parent_ownership(db, data, owner)
        if owner is not None:
            data["owner_id"] = owner.id
            if model.__name__ == "Exercise":
                data["is_custom"] = True
        obj = model(**data)
        db.add(obj)
        try:
            db.flush()
            if post_create:
                post_create(db, obj, data)
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(
                status_code=409, detail="This record conflicts with an existing record or references a missing record."
            ) from exc
        db.refresh(obj)
        return obj

    @router.patch("/{item_id}", response_model=out_schema)
    def update_item(item_id: int, payload: update_schema, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):  # type: ignore[valid-type]
        if owner is not None and not hasattr(model, "owner_id"):
            raise HTTPException(status_code=403, detail="Shared catalogue entries are read-only.")
        obj = _get_or_404(db, item_id, owner)
        if owner is not None and model.__name__ == "Exercise" and (not obj.is_custom or obj.owner_id != owner.id):
            raise HTTPException(status_code=404, detail=f"Exercise {item_id} not found")
        changes = payload.model_dump(exclude_unset=True)
        if owner is not None and model.__name__ == "Exercise":
            if changes.get("is_custom") is False:
                raise HTTPException(status_code=403, detail="Cloud custom exercises must remain private to their account.")
            changes["is_custom"] = True
        _validate_parent_ownership(db, changes, owner)
        old_values = {column.name: getattr(obj, column.name) for column in columns}
        for key, value in changes.items():
            setattr(obj, key, value)
        try:
            db.flush()
            if post_update:
                post_update(db, obj, changes, old_values)
            db.commit()
        except IntegrityError as exc:
            db.rollback()
            raise HTTPException(
                status_code=409, detail="This update conflicts with an existing record or references a missing record."
            ) from exc
        db.refresh(obj)
        return obj

    @router.delete("/{item_id}", status_code=delete_status)
    def delete_item(item_id: int, db: Session = Depends(get_db), owner: CloudUser | None = Depends(get_tenant_owner)):
        if owner is not None and not hasattr(model, "owner_id"):
            raise HTTPException(status_code=403, detail="Shared catalogue entries are read-only.")
        obj = _get_or_404(db, item_id, owner)
        if owner is not None and model.__name__ == "Exercise" and (not obj.is_custom or obj.owner_id != owner.id):
            raise HTTPException(status_code=404, detail=f"Exercise {item_id} not found")
        if pre_delete:
            pre_delete(db, obj)
        db.delete(obj)
        db.commit()
        if delete_status == 204:
            return Response(status_code=204)
        return {"message": f"Deleted {model.__name__} {item_id}"}

    return router


def stamp_completion(obj, changes: dict, done_field: str, at_field: str) -> None:
    if done_field in changes:
        if getattr(obj, done_field):
            if getattr(obj, at_field) is None:
                setattr(obj, at_field, utcnow())
        else:
            setattr(obj, at_field, None)
