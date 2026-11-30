from fastapi import HTTPException
from unittest.mock import patch
import pytest

from routers import technician_app, repairs
from core.security import AuthenticatedUser


def test_unknown_repair_cannot_display_invented_details():
    actor = AuthenticatedUser(id="32b27cda-ec8f-4bf2-b1ef-96619e13ca66", roles=["customer"])
    with patch.object(repairs, "supabase") as db:
        query = db.table.return_value.select.return_value.eq.return_value.eq.return_value
        query.limit.return_value.execute.return_value.data = []
        with pytest.raises(HTTPException) as missing:
            repairs.get_repair_details("921ba034-3822-46a0-ad8a-5c2b6f9b5811",user=actor)
        assert missing.value.status_code == 404


def test_no_profile_acknowledgement_on_empty_update():
    actor = AuthenticatedUser(id="921ba034-3822-46a0-ad8a-5c2b6f9b5811", roles=["technician"])
    with patch.object(technician_app, "supabase") as db:
        query = db.table.return_value.update.return_value.eq.return_value.eq.return_value
        query.execute.return_value.data = []
        with pytest.raises(HTTPException) as missing:
            technician_app.update_technician_profile(technician_app.ProfileUpdate(bio="HVAC", availability_status="busy"), user=actor)
        assert missing.value.status_code == 404
        db.table.return_value.update.return_value.eq.assert_called_once_with("user_id", actor.id)
