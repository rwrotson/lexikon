from fastapi import APIRouter

from app.api.errors import PROBLEM_RESPONSES
from app.api.v1.auth import router as auth_router
from app.api.v1.dictionary import router as dictionary_router
from app.api.v1.overview import router as overview_router
from app.api.v1.reviews import router as reviews_router
from app.api.v1.translations import router as translations_router
from app.api.v1.words import router as words_router

router = APIRouter(prefix="/api/v1", responses=PROBLEM_RESPONSES)
router.include_router(auth_router)
router.include_router(words_router)
router.include_router(reviews_router)
router.include_router(overview_router)
router.include_router(translations_router)
router.include_router(dictionary_router)
