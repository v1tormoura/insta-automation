from typing import Optional

from pydantic import BaseModel, Field


class _ComConta(BaseModel):
    account_id: str = Field(min_length=1, max_length=64)


class LoginRequest(_ComConta):
    username: str = Field(min_length=1, max_length=64)
    password: str = Field(min_length=1, max_length=256)
    proxy: Optional[str] = Field(default=None, max_length=300)


class CodeRequest(_ComConta):
    code: str = Field(min_length=4, max_length=12, pattern=r"^[0-9 ]+$")


class LoadRequest(_ComConta):
    settings: dict
    proxy: Optional[str] = Field(default=None, max_length=300)


class AccountRequest(_ComConta):
    pass


class PublishReelRequest(_ComConta):
    media_path: str
    caption: str = Field(default="", max_length=2200)
    cover_path: Optional[str] = None


class PublishPostRequest(_ComConta):
    media_path: str
    caption: str = Field(default="", max_length=2200)


class PublishStoryRequest(_ComConta):
    media_path: str


class PublishCommentRequest(_ComConta):
    media_id: str = Field(min_length=1, max_length=64)
    text: str = Field(min_length=1, max_length=2200)
