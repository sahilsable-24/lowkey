import pytest

from tests.friends.helpers import make_friends


@pytest.fixture
async def friends(people):
    """Sahil is friends with Asha and Ravi, who don't know each other."""
    sahil, asha, ravi = people
    await make_friends(sahil, asha, "asha")
    await make_friends(sahil, ravi, "ravi")
    return people
