from app import models
from app.cloud_auth import CloudUser, get_tenant_owner
from app.main import app


def test_generic_crud_isolates_accounts(client):
    app.dependency_overrides[get_tenant_owner] = lambda: CloudUser(
        id="11111111-1111-4111-8111-111111111111", email="one@example.test"
    )
    try:
        created = client.post("/api/tasks", json={"title": "Account one's task"})
        assert created.status_code == 201, created.text
        task_id = created.json()["id"]

        app.dependency_overrides[get_tenant_owner] = lambda: CloudUser(
            id="22222222-2222-4222-8222-222222222222", email="two@example.test"
        )
        assert client.get("/api/tasks").json() == []
        assert client.get(f"/api/tasks/{task_id}").status_code == 404
        assert client.post("/api/tasks", json={"title": "cross-tenant child", "parent_id": task_id}).status_code == 404
        assert client.patch(f"/api/tasks/{task_id}", json={"title": "stolen"}).status_code == 404
        assert client.delete(f"/api/tasks/{task_id}").status_code == 404

        app.dependency_overrides[get_tenant_owner] = lambda: CloudUser(
            id="11111111-1111-4111-8111-111111111111", email="one@example.test"
        )
        own = client.get(f"/api/tasks/{task_id}")
        assert own.status_code == 200
        assert own.json()["title"] == "Account one's task"
        db = __import__("app.database", fromlist=["SessionLocal"]).SessionLocal()
        try:
            row = db.get(models.Task, task_id)
            assert row.owner_id == "11111111-1111-4111-8111-111111111111"
        finally:
            db.close()
    finally:
        app.dependency_overrides.pop(get_tenant_owner, None)
