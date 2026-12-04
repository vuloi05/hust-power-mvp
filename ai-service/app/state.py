"""Shared runtime singletons for routers and lifespan management."""

from app.agent.orchestrator import AiOrchestrator
from app.core.llm_router import LlmRouter


class RuntimeState:
    def __init__(self) -> None:
        self._llm_router: LlmRouter | None = None
        self._orchestrator: AiOrchestrator | None = None

    def get_llm_router(self) -> LlmRouter:
        if self._llm_router is None:
            self._llm_router = LlmRouter()
        return self._llm_router

    def set_llm_router(self, router: LlmRouter) -> None:
        self._llm_router = router
        self._orchestrator = AiOrchestrator(llm_router=router)

    def get_orchestrator(self) -> AiOrchestrator:
        if self._orchestrator is None:
            self._orchestrator = AiOrchestrator(llm_router=self.get_llm_router())
        return self._orchestrator

    def set_orchestrator(self, orchestrator: AiOrchestrator) -> None:
        self._orchestrator = orchestrator


runtime_state = RuntimeState()
