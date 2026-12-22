from http import HTTPStatus
from typing import Any

from fastapi import FastAPI, Request
from fastapi.encoders import jsonable_encoder
from fastapi.exceptions import RequestValidationError
from starlette.exceptions import HTTPException
from starlette.responses import Response

from app.core.problems import PROBLEM_MEDIA_TYPE, Problem, problem_response
from app.services.accounts import InvalidCredentialsError
from app.services.dictionary import DictionaryUnavailableError
from app.services.errors import ConflictError, InvalidInputError, NotFoundError, UnavailableError
from app.services.identity import (
    AccessNotGrantedError,
    EmailNotVerifiedError,
    EmailTakenError,
    IdentityUnavailableError,
    InvalidAccessTokenError,
)
from app.services.translation import TranslationUnavailableError


def problem_responses(*statuses: int) -> dict[int | str, dict[str, Any]]:
    """Document error statuses as problem details in OpenAPI."""
    content = {PROBLEM_MEDIA_TYPE: {"schema": {"$ref": "#/components/schemas/Problem"}}}
    return {
        status: {"model": Problem, "description": HTTPStatus(status).phrase, "content": content}
        for status in statuses
    }


ACCOUNT_PROBLEMS: dict[type[Exception], str] = {
    AccessNotGrantedError: "urn:lexikon:access-not-granted",
    EmailNotVerifiedError: "urn:lexikon:email-not-verified",
    EmailTakenError: "urn:lexikon:email-taken",
}
PROBLEM_RESPONSES = problem_responses(422, 500, 503)


async def http_error(request: Request, exc: Exception) -> Response:
    """Render an HTTP exception as a problem response."""
    if not isinstance(exc, HTTPException):
        raise TypeError("Expected HTTPException")
    return problem_response(
        exc.status_code, detail=exc.detail, instance=request.url.path, headers=exc.headers
    )


async def validation_error(request: Request, exc: Exception) -> Response:
    """Render request validation failures as problem responses."""
    if not isinstance(exc, RequestValidationError):
        raise TypeError("Expected RequestValidationError")
    return problem_response(
        422,
        detail="Request validation failed",
        instance=request.url.path,
        errors=jsonable_encoder(exc.errors()),
    )


async def unauthorized(request: Request, exc: Exception) -> Response:
    """Render rejected credentials as a problem response."""
    return problem_response(401, detail=str(exc), instance=request.url.path)


async def invalid_access_token(request: Request, exc: Exception) -> Response:
    """Render a rejected access token as a problem response with a bearer challenge."""
    return problem_response(
        401,
        detail=str(exc),
        instance=request.url.path,
        headers={"WWW-Authenticate": 'Bearer error="invalid_token"'},
    )


async def account_refused(request: Request, exc: Exception) -> Response:
    """Render a valid login that cannot use Lexikon; the type tells clients the reason."""
    return problem_response(
        403, detail=str(exc), instance=request.url.path, type=ACCOUNT_PROBLEMS[type(exc)]
    )


async def identity_unavailable(request: Request, exc: Exception) -> Response:
    """Render missing signing keys as a temporary failure rather than a rejected login."""
    return problem_response(
        503,
        detail=str(exc),
        instance=request.url.path,
        headers={"Retry-After": "5"},
        type="urn:lexikon:identity-unavailable",
    )


async def not_found(request: Request, exc: Exception) -> Response:
    """Render a missing resource as a problem response."""
    return problem_response(404, detail=str(exc), instance=request.url.path)


async def conflict(request: Request, exc: Exception) -> Response:
    """Render a service conflict as a problem response."""
    return problem_response(409, detail=str(exc), instance=request.url.path)


async def invalid_input(request: Request, exc: Exception) -> Response:
    """Render input that breaks a business rule as a problem response."""
    return problem_response(422, detail=str(exc), instance=request.url.path)


async def bad_gateway(request: Request, exc: Exception) -> Response:
    """Render an upstream provider failure as a problem response."""
    return problem_response(502, detail=str(exc), instance=request.url.path)


async def service_unavailable(request: Request, exc: Exception) -> Response:
    """Render an unreachable backend as a problem response."""
    return problem_response(503, detail=str(exc), instance=request.url.path)


def register_error_handlers(application: FastAPI) -> None:
    """Render HTTP, validation and use-case errors as RFC 9457 problem details."""
    application.add_exception_handler(HTTPException, http_error)
    application.add_exception_handler(RequestValidationError, validation_error)
    application.add_exception_handler(InvalidCredentialsError, unauthorized)
    application.add_exception_handler(InvalidAccessTokenError, invalid_access_token)
    for error in ACCOUNT_PROBLEMS:
        application.add_exception_handler(error, account_refused)
    application.add_exception_handler(IdentityUnavailableError, identity_unavailable)
    application.add_exception_handler(NotFoundError, not_found)
    application.add_exception_handler(ConflictError, conflict)
    application.add_exception_handler(InvalidInputError, invalid_input)
    application.add_exception_handler(TranslationUnavailableError, bad_gateway)
    application.add_exception_handler(DictionaryUnavailableError, bad_gateway)
    application.add_exception_handler(UnavailableError, service_unavailable)
