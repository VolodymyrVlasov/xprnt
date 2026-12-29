from decimal import Decimal

from pydantic import model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env.dev", extra="ignore")

    ENV: str = "dev"
    ORDER_DB_URL: str = "postgresql+asyncpg://postgres:postgres@localhost:5432/order_db"
    REDIS_URL: str = "redis://localhost:6379"
    JWT_SECRET: str = "change_me_in_production"
    JWT_ALGORITHM: str = "HS256"
    JWT_ACCESS_TOKEN_EXPIRE_MINUTES: int = 30
    JWT_REFRESH_TOKEN_EXPIRE_DAYS: int = 30

    # Sign-in of employees
    LOGIN_MAX_ATTEMPTS: int = 5
    LOGIN_LOCK_MINUTES: int = 15
    ACCESS_LINK_DAYS: int = 7
    # the first admin: gets a one-time link in the log, there is no password in the code
    ADMIN_EMAIL: str = ""
    ADMIN_URL: str = "http://localhost:3002"

    # Keys of the services are entered in «Модулі» and stored encrypted with this secret; empty — with JWT_SECRET.
    # When it is lost, the keys must be entered again.
    MODULE_KEYS_SECRET: str = ""

    # where Google returns a client of the site; an employee returns to ADMIN_URL
    GOOGLE_REDIRECT_URI: str = "http://localhost:8000/api/v1/auth/google/callback"

    # where LiqPay and monobank can reach this service from the internet, https://…; empty — they are only asked by the worker
    PUBLIC_API_URL: str = ""

    # OTP
    OTP_CODE_LENGTH: int = 6
    OTP_EXPIRE_MINUTES: int = 5
    OTP_MAX_ATTEMPTS: int = 3
    OTP_RESEND_COOLDOWN_SECONDS: int = 60

    # Internal service URLs
    DESIGN_SERVICE_URL: str = "http://design-service:8000"
    CALCULATOR_SERVICE_URL: str = "http://calculator-service:8002"

    # Rates until the National Bank has answered or the admin has set the own ones
    EUR_UAH_RATE: Decimal = Decimal("43.50")
    USD_UAH_RATE: Decimal = Decimal("41.50")

    # Pictures, photos and training files of the admin panel
    FILES_DIR: str = "files"

    @model_validator(mode="after")
    def _own_secret(self) -> "Settings":
        if self.ENV != "dev" and self.JWT_SECRET in ("", "change_me_in_production", "CHANGE_THIS_TO_STRONG_SECRET"):
            raise ValueError("Set JWT_SECRET: with the default one anybody can sign in")
        return self


settings = Settings()
