import uuid
from typing import Optional

from pydantic import BaseModel, ConfigDict


class UserUpdate(BaseModel):
    name: Optional[str] = None
    middlename: Optional[str] = None
    lastname: Optional[str] = None
    phone1: Optional[str] = None
    phone2: Optional[str] = None
    telegram: Optional[str] = None
    team_id: Optional[uuid.UUID] = None


class RoleResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    role: str


class UserResponse(BaseModel):
    model_config = ConfigDict(from_attributes=True)

    id: uuid.UUID
    email: Optional[str] = None
    name: str
    middlename: Optional[str] = None
    lastname: Optional[str] = None
    phone1: Optional[str] = None
    phone2: Optional[str] = None
    telegram: Optional[str] = None
    role_id: uuid.UUID
    team_id: Optional[uuid.UUID] = None
    role: Optional[RoleResponse] = None


class MeResponse(UserResponse):
    # «Права доступу» of the role, only what differs from the defaults
    rights: dict[str, bool] = {}
    # every access right of the person, the highest first; `role` is the first of them
    roles: list[str] = []
