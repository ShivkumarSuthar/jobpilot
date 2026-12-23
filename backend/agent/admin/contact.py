"""Admin Enquiries Inbox: contact messages CRUD."""
from __future__ import annotations

import json

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, Field

from .. import db
from ..deps import get_conn, require_admin
from .common import audit

router = APIRouter()


class ContactMessagePatch(BaseModel):
    status: str | None = Field(default=None, pattern="^(new|replied|archived)$")
    admin_note: str | None = Field(default=None, max_length=1000)


@router.get("/contact-messages")
def get_contact_messages(
    status: str = "",
    limit: int = 100,
    _: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    items, counts = db.list_contact_messages(conn, status=status, limit=limit)
    return {"items": items, "counts": counts}


@router.patch("/contact-messages/{msg_id}")
def patch_contact_message(
    msg_id: int,
    body: ContactMessagePatch,
    admin_id: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    if body.status is None and body.admin_note is None:
        raise HTTPException(400, "Nothing to update")
    updated = db.update_contact_message(conn, msg_id, status=body.status, admin_note=body.admin_note)
    if not updated:
        raise HTTPException(404, "Contact message not found")
    audit(
        conn,
        admin_id,
        "contact_message_update",
        None,
        f"msg#{msg_id}: {json.dumps(body.model_dump(exclude_none=True))}"[:300],
    )
    return updated


@router.delete("/contact-messages/{msg_id}")
def remove_contact_message(
    msg_id: int,
    admin_id: int = Depends(require_admin),
    conn=Depends(get_conn),
):
    if not db.delete_contact_message(conn, msg_id):
        raise HTTPException(404, "Contact message not found")
    audit(conn, admin_id, "contact_message_delete", None, f"msg#{msg_id}")
    return {"ok": True}
