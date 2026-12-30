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

    def _get_or_404(db: Session, item_id: int):
        obj = db.get(model, item_id)
        if obj is None:
            raise HTTPException(status_code=404, detail=f"{model.__name__} {item_id} not found")
        return obj

    @router.get("", response_model=list[out_schema])
    def list_items(request: Request, db: Session = Depends(get_db)):
        query = db.query(model)
        for key, raw in request.query_params.multi_items():
            if key not in allowed_filters or key not in columns:
                continue
            query = query.filter(columns[key] == _cast(columns[key], raw))
        ordering = order_by() if order_by else [model.id.asc()]
        return query.order_by(*ordering).all()

    @router.get("/{item_id}", response_model=out_schema)
    def get_item(item_id: int, db: Session = Depends(get_db)):
        return _get_or_404(db, item_id)

    @router.post("", response_model=out_schema, status_code=status.HTTP_201_CREATED)
    def create_item(payload: create_schema, db: Session = Depends(get_db)):  # type: ignore[valid-type]
        data = payload.model_dump()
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
    def update_item(item_id: int, payload: update_schema, db: Session = Depends(get_db)):  # type: ignore[valid-type]
        obj = _get_or_404(db, item_id)
        changes = payload.model_dump(exclude_unset=True)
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
    def delete_item(item_id: int, db: Session = Depends(get_db)):
        obj = _get_or_404(db, item_id)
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
