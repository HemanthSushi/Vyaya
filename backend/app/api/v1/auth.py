import redis.asyncio as aioredis
from fastapi import APIRouter, Depends, Request, Response, status
from sqlalchemy.ext.asyncio import AsyncSession

from app.api.deps import get_current_user, prime_user_cache
from app.core.config import settings
from app.core.database import get_db
from app.core.redis import get_redis
from app.models.user import User
from app.schemas.auth import (
    AuthResponse,
    ForgotPasswordRequest,
    MessageResponse,
    ResendOtpRequest,
    ResetPasswordRequest,
    SignInRequest,
    SignUpRequest,
    SignUpResponse,
    UserResponse,
    VerifyOtpRequest,
)
from app.services.auth_service import (
    TokenPair,
    authenticate_user,
    register_user,
    request_password_reset,
    resend_signup_otp,
    reset_password_with_otp,
    revoke_refresh_session,
    rotate_refresh_session,
    verify_signup_otp,
)

router = APIRouter(prefix="/auth", tags=["auth"])


def set_auth_cookies(response: Response, tokens: TokenPair) -> None:
    response.set_cookie(
        key=settings.ACCESS_COOKIE_NAME,
        value=tokens.access_token,
        max_age=settings.ACCESS_TOKEN_EXPIRE_MINUTES * 60,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.COOKIE_DOMAIN,
    )
    response.set_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        value=tokens.refresh_token,
        max_age=settings.REFRESH_TOKEN_EXPIRE_DAYS * 86400,
        path=f"{settings.API_V1_PREFIX}/auth",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.COOKIE_DOMAIN,
    )


def clear_auth_cookies(response: Response) -> None:
    response.delete_cookie(
        key=settings.ACCESS_COOKIE_NAME,
        path="/",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.COOKIE_DOMAIN,
    )
    response.delete_cookie(
        key=settings.REFRESH_COOKIE_NAME,
        path=f"{settings.API_V1_PREFIX}/auth",
        httponly=True,
        secure=settings.cookie_secure,
        samesite=settings.cookie_samesite,
        domain=settings.COOKIE_DOMAIN,
    )


def _client_ip(request: Request) -> str:
    forwarded_for = request.headers.get("X-Forwarded-For")
    if forwarded_for:
        return forwarded_for.split(",")[0].strip()
    return request.client.host if request.client else "unknown"


@router.post("/signup", response_model=SignUpResponse, status_code=status.HTTP_201_CREATED)
async def signup(
    payload: SignUpRequest,
    request: Request,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> SignUpResponse:
    """Register a new user and send a 6-digit email verification OTP via Brevo."""
    user = await register_user(
        db=db,
        redis=redis,
        payload=payload,
        client_ip=_client_ip(request),
    )
    return SignUpResponse(
        message="Verification code sent to your email.",
        email=user.email,
        requires_verification=True,
        otp_expires_in_seconds=settings.OTP_EXPIRE_SECONDS,
    )


@router.post("/verify-otp", response_model=AuthResponse)
async def verify_otp(
    payload: VerifyOtpRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> AuthResponse:
    """Verify the 6-digit OTP, activate the account, and issue session cookies."""
    user, tokens = await verify_signup_otp(
        db=db,
        redis=redis,
        email=payload.email,
        otp=payload.otp,
    )
    set_auth_cookies(response, tokens)
    await prime_user_cache(redis, user)
    return AuthResponse(
        message="Email verified successfully.",
        user=UserResponse.model_validate(user),
    )


@router.post("/resend-otp", response_model=MessageResponse)
async def resend_otp(
    payload: ResendOtpRequest,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> MessageResponse:
    """Resend the 6-digit email verification code subject to cooldown and rate limits."""
    await resend_signup_otp(db=db, redis=redis, email=payload.email)
    return MessageResponse(
        message="If your account is awaiting verification, a new code has been sent."
    )


@router.post("/signin", response_model=AuthResponse)
async def signin(
    payload: SignInRequest,
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> AuthResponse:
    """Sign in via username, email, or mobile number and issue HttpOnly JWT cookies."""
    user, tokens = await authenticate_user(
        db=db,
        redis=redis,
        payload=payload,
        client_ip=_client_ip(request),
    )
    set_auth_cookies(response, tokens)
    await prime_user_cache(redis, user)
    return AuthResponse(
        message="Signed in successfully.",
        user=UserResponse.model_validate(user),
    )


@router.post("/refresh", response_model=AuthResponse)
async def refresh(
    request: Request,
    response: Response,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> AuthResponse:
    """Rotate refresh token and issue fresh Access and Refresh HttpOnly cookies."""
    refresh_token = request.cookies.get(settings.REFRESH_COOKIE_NAME)
    user, tokens = await rotate_refresh_session(
        db=db,
        redis=redis,
        refresh_token=refresh_token,
    )
    set_auth_cookies(response, tokens)
    await prime_user_cache(redis, user)
    return AuthResponse(
        message="Session refreshed.",
        user=UserResponse.model_validate(user),
    )


@router.post("/logout", response_model=MessageResponse)
async def logout(
    request: Request,
    response: Response,
    redis: aioredis.Redis = Depends(get_redis),
) -> MessageResponse:
    """Revoke refresh token in Redis and clear auth cookies."""
    refresh_token = request.cookies.get(settings.REFRESH_COOKIE_NAME)
    await revoke_refresh_session(redis=redis, refresh_token=refresh_token)
    clear_auth_cookies(response)
    return MessageResponse(message="Logged out successfully.")


@router.get("/me", response_model=UserResponse)
async def me(current_user: User = Depends(get_current_user)) -> UserResponse:
    """Return the currently authenticated user profile."""
    return UserResponse.model_validate(current_user)


@router.post("/forgot-password", response_model=MessageResponse)
async def forgot_password(
    payload: ForgotPasswordRequest,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> MessageResponse:
    """Send a 6-digit password reset code via Brevo email."""
    await request_password_reset(db=db, redis=redis, email=payload.email)
    return MessageResponse(
        message="If an account exists for that email, a password reset code has been sent."
    )


@router.post("/reset-password", response_model=AuthResponse)
async def reset_password(
    payload: ResetPasswordRequest,
    response: Response,
    db: AsyncSession = Depends(get_db),
    redis: aioredis.Redis = Depends(get_redis),
) -> AuthResponse:
    """Reset password using OTP and immediately sign the user in."""
    user, tokens = await reset_password_with_otp(
        db=db,
        redis=redis,
        email=payload.email,
        otp=payload.otp,
        new_password=payload.new_password,
    )
    set_auth_cookies(response, tokens)
    await prime_user_cache(redis, user)
    return AuthResponse(
        message="Password updated successfully.",
        user=UserResponse.model_validate(user),
    )
