class ServiceError(Exception):
    """Base class for expected use-case failures rendered by HTTP handlers."""


class NotFoundError(ServiceError):
    """The requested resource does not exist."""


class ConflictError(ServiceError):
    """The request conflicts with the current state of a resource."""


class InvalidInputError(ServiceError):
    """The input passed schema validation but breaks a business rule."""


class UnavailableError(ServiceError):
    """A backend the use case needs cannot be reached."""
