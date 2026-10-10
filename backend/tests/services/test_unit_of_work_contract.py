import pytest

from tests.contracts.unit_of_work import LexikonUnitOfWorkContract, UnitOfWorkFactory
from tests.fakes import FakeDatabase, FakeUnitOfWork


class TestFakeUnitOfWork(LexikonUnitOfWorkContract):
    @pytest.fixture
    def unit_of_work_factory(self) -> UnitOfWorkFactory:
        database = FakeDatabase()
        return lambda: FakeUnitOfWork(database)
