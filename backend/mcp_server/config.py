from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    qdrant_url: str = "http://localhost:6333"
    qdrant_collection: str = "enterprise_docs"
    postgres_dsn: str = "postgresql://platform:platform@localhost:5432/platform"
    jwt_secret: str = "dev-secret-change-me"
    jwt_algorithm: str = "HS256"

    class Config:
        env_file = ".env"


settings = Settings()
