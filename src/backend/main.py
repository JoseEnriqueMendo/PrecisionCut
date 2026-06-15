"""PrecisionCut Studio — FastAPI backend entry point."""

import os
import logging
from contextlib import asynccontextmanager

from fastapi import FastAPI
from fastapi.middleware.cors import CORSMiddleware

from api import video, system, export, jobs, merge

logging.basicConfig(
    level=logging.INFO,
    format="%(asctime)s [%(levelname)s] %(name)s: %(message)s",
)
logger = logging.getLogger("precisioncut")

BACKEND_PORT = int(os.environ.get("PRECISIONCUT_PORT", "8765"))


@asynccontextmanager
async def lifespan(app: FastAPI):
    logger.info("PrecisionCut backend starting on port %d", BACKEND_PORT)
    yield
    logger.info("PrecisionCut backend shutting down")


app = FastAPI(
    title="PrecisionCut Studio API",
    version="0.1.0",
    description="Backend for PrecisionCut Studio video editing application",
    lifespan=lifespan,
)

app.add_middleware(
    CORSMiddleware,
    allow_origins=["http://localhost:5173", "app://.", "file://"],
    allow_credentials=True,
    allow_methods=["*"],
    allow_headers=["*"],
)

app.include_router(video.router,  prefix="/video",  tags=["video"])
app.include_router(system.router, prefix="/system", tags=["system"])
app.include_router(export.router, prefix="/export", tags=["export"])
app.include_router(jobs.router,   prefix="/jobs",   tags=["jobs"])
app.include_router(merge.router,  prefix="/merge",  tags=["merge"])


@app.get("/health")
async def health():
    return {"status": "ok", "version": "0.1.0"}


if __name__ == "__main__":
    import uvicorn
    uvicorn.run(
        "main:app",
        host="127.0.0.1",
        port=BACKEND_PORT,
        reload=False,
        log_level="info",
    )
