import hashlib
from pathlib import Path
from typing import Protocol
from uuid import uuid4

from fastapi import HTTPException

from app.core.config import settings


class StorageBackend(Protocol):
    def save(self, *, extension: str, data: bytes) -> str:
        ...

    def read(self, storage_key: str) -> bytes:
        ...

    def delete(self, storage_key: str) -> None:
        ...


class LocalDiskStorageBackend:
    """Safe local disk storage isolated inside DOCUMENT_STORAGE_DIR."""

    def __init__(self, base_dir: str | Path) -> None:
        self.base_dir = Path(base_dir).resolve()
        self.base_dir.mkdir(parents=True, exist_ok=True)

    def _resolve_key(self, storage_key: str) -> Path:
        candidate = (self.base_dir / storage_key).resolve()
        if not candidate.is_relative_to(self.base_dir):
            raise HTTPException(400, "Invalid storage key")
        return candidate

    def save(self, *, extension: str, data: bytes) -> str:
        safe_ext = extension.lower()
        key = f"{uuid4().hex}{safe_ext}"
        dest = self._resolve_key(key)
        dest.write_bytes(data)
        return key

    def read(self, storage_key: str) -> bytes:
        path = self._resolve_key(storage_key)
        if not path.is_file():
            raise HTTPException(404, "Stored document file not found")
        return path.read_bytes()

    def delete(self, storage_key: str) -> None:
        path = self._resolve_key(storage_key)
        if path.is_file():
            path.unlink()


def get_storage_backend() -> StorageBackend:
    return LocalDiskStorageBackend(settings.DOCUMENT_STORAGE_DIR)


def compute_sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()
