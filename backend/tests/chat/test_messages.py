import asyncio
import uuid

import httpx
import pytest
from sqlalchemy import delete, func, select

from app.main import app
from app.models import Conversation, ConversationKey, ConversationMember, Message
from tests.helpers import KEYS, SALT, login_code


@pytest.fixture
async def people(client):
    """Three logged-in people, each with their own browser."""
    browsers = {}
    for name in ("sahil", "asha", "stranger"):
        browser = httpx.AsyncClient(
            transport=httpx.ASGITransport(app=app), base_url="http://test"
        )
        body = {
            "username": name,
            "email": f"{name}@example.com",
            "display_name": name.title(),
            "login_code": login_code(name),
            "password_salt": SALT,
            "kdf_rounds": 600_000,
            "keys": KEYS,
        }
        browser.user_id = (await browser.post("/auth/register", json=body)).json()["id"]
        login = {"identifier": name, "login_code": login_code(name)}
        assert (await browser.post("/auth/login", json=login)).status_code == 200
        browsers[name] = browser
    yield browsers
    for browser in browsers.values():
        await browser.aclose()


async def make_dm(session, *members):
    ids = sorted(member.user_id for member in members)
    chat = Conversation(type="dm", dm_key=":".join(ids))
    session.add(chat)
    await session.flush()
    session.add_all(
        ConversationMember(conversation_id=chat.id, user_id=uuid.UUID(i)) for i in ids
    )
    await session.commit()
    return f"/conversations/{chat.id}"


@pytest.fixture
async def chat(session, people):
    return await make_dm(session, people["sahil"], people["asha"])


def new_key(*members, number=1):
    return {
        "key_number": number,
        "copies": [
            {
                "user_id": member.user_id,
                "ephemeral_public": "B" + "e" * 86,
                "locked_key": member.user_id[-1] * 80,
                "signature": "s" * 86,
            }
            for member in members
        ],
    }


def message(content="c" * 40, number=1, **changes):
    return {
        "client_id": str(uuid.uuid4()),
        "key_number": number,
        "nonce": "n" * 16,
        "ciphertext": content,
        "signature": "s" * 86,
    } | changes


async def with_key(chat, people):
    keys = new_key(people["sahil"], people["asha"])
    assert (await people["sahil"].post(f"{chat}/keys", json=keys)).status_code == 201


async def test_two_people_exchange_messages(chat, people):
    await with_key(chat, people)
    sahil, asha = people["sahil"], people["asha"]
    hello, reply = message("h" * 40), message("r" * 40)

    assert (await sahil.post(f"{chat}/messages", json=hello)).status_code == 201
    assert (await asha.post(f"{chat}/messages", json=reply)).status_code == 201

    for browser in (sahil, asha):
        page = (await browser.get(f"{chat}/messages")).json()
        assert page["next_before"] is None
        assert [m["sender_id"] for m in page["messages"]] == [
            asha.user_id,
            sahil.user_id,
        ]
        assert page["messages"][1].items() >= hello.items()


async def test_strangers_and_logged_out_people_get_nothing(chat, people, client):
    await with_key(chat, people)
    missing = f"/conversations/{uuid.uuid4()}"
    keys = new_key(people["stranger"], number=2)
    for browser, code in ((people["stranger"], 404), (client, 401)):
        for url in (chat, missing):
            answers = [
                await browser.get(f"{url}/messages"),
                await browser.get(f"{url}/keys"),
                await browser.post(f"{url}/messages", json=message()),
                await browser.post(f"{url}/keys", json=keys),
            ]
            assert [a.status_code for a in answers] == [code] * 4
            assert len({a.text for a in answers}) == 1
    assert (await people["stranger"].get("/conversations")).json() == []
    assert (await client.get("/conversations")).status_code == 401


async def test_pages_cover_everything_once_even_as_new_messages_arrive(chat, people):
    await with_key(chat, people)
    sahil = people["sahil"]
    sent = [message() for _ in range(7)]
    for body in sent:
        await sahil.post(f"{chat}/messages", json=body)

    seen, before = [], None
    while True:
        params = {"limit": 3} | ({"before": before} if before else {})
        page = (await sahil.get(f"{chat}/messages", params=params)).json()
        seen += [m["client_id"] for m in page["messages"]]
        before = page["next_before"]
        if before is None:
            break
        await sahil.post(f"{chat}/messages", json=message())

    assert seen == [body["client_id"] for body in reversed(sent)]
    bad = await sahil.get(f"{chat}/messages", params={"limit": 101})
    assert bad.status_code == 422


async def test_retrying_a_message_saves_it_once(chat, people, session):
    await with_key(chat, people)
    body = message()
    answers = await asyncio.gather(
        *[people["sahil"].post(f"{chat}/messages", json=body) for _ in range(4)]
    )
    assert {a.status_code for a in answers} == {201}
    assert len({a.json()["id"] for a in answers}) == 1
    assert await session.scalar(select(func.count()).select_from(Message)) == 1
    # Someone else using the same id is a different message.
    other = await people["asha"].post(f"{chat}/messages", json=body)
    assert other.json()["id"] != answers[0].json()["id"]


async def test_each_member_gets_their_own_copy_of_the_key(chat, people):
    await with_key(chat, people)
    for name in ("sahil", "asha"):
        (key,) = (await people[name].get(f"{chat}/keys")).json()
        assert key["key_number"] == 1
        assert key["created_by"] == people["sahil"].user_id
        assert key["locked_key"] == people[name].user_id[-1] * 80


async def test_two_people_opening_a_chat_make_one_key(chat, people, session):
    body = new_key(people["sahil"], people["asha"])
    answers = await asyncio.gather(
        *[people[n].post(f"{chat}/keys", json=body) for n in ("sahil", "asha")]
    )
    assert sorted(a.status_code for a in answers) == [201, 409]
    makers = select(func.count(ConversationKey.created_by.distinct()))
    assert await session.scalar(makers) == 1


async def test_a_key_must_cover_exactly_the_members(chat, people):
    sahil, asha, stranger = people.values()
    for members in ((sahil,), (sahil, asha, stranger), (sahil, stranger), (sahil, sahil)):
        response = await sahil.post(f"{chat}/keys", json=new_key(*members))
        assert response.status_code == 409
    skipped = await sahil.post(f"{chat}/keys", json=new_key(sahil, asha, number=2))
    assert skipped.status_code == 409


async def test_messages_must_use_the_latest_key(chat, people):
    sahil, asha = people["sahil"], people["asha"]
    assert (await sahil.post(f"{chat}/messages", json=message())).status_code == 409
    await with_key(chat, people)
    await sahil.post(f"{chat}/keys", json=new_key(sahil, asha, number=2))
    old = await sahil.post(f"{chat}/messages", json=message(number=1))
    new = await sahil.post(f"{chat}/messages", json=message(number=2))
    assert (old.status_code, new.status_code) == (409, 201)


@pytest.mark.parametrize(
    "change",
    [
        {"ciphertext": "hello, this is plain text!"},
        {"ciphertext": "c" * 22001},
        {"ciphertext": "c" * 22},
        {"nonce": "n" * 15},
        {"signature": "s" * 85},
        {"client_id": "1"},
    ],
)
async def test_malformed_messages_are_refused(chat, people, change):
    await with_key(chat, people)
    response = await people["sahil"].post(f"{chat}/messages", json=message(**change))
    assert response.status_code == 422


async def test_conversation_list(session, people):
    sahil, asha, other = people.values()
    first = await make_dm(session, sahil, asha)
    second = await make_dm(session, sahil, other)

    listed = (await sahil.get("/conversations")).json()
    assert [f"/conversations/{c['id']}" for c in listed] == [second, first]
    assert listed[0]["last_message"] is None

    # A new message moves its chat to the top.
    await sahil.post(f"{first}/keys", json=new_key(sahil, asha))
    for content in ("1" * 40, "2" * 40):
        await asha.post(f"{first}/messages", json=message(content))
    top = (await sahil.get("/conversations")).json()[0]
    assert f"/conversations/{top['id']}" == first
    assert top["last_message"]["ciphertext"] == "2" * 40
    assert {m["username"] for m in top["members"]} == {"sahil", "asha"}
    assert "email" not in top["members"][0]
    assert top["members"][0]["receive_public"] == KEYS["receive_public"]

    assert len((await asha.get("/conversations")).json()) == 1


class Inbox:
    """Collects what arrives on one live connection."""

    def __init__(self, connection, event):
        self.messages = []
        self._arrived = asyncio.Condition()
        connection.on(event, self._add)

    async def _add(self, data):
        async with self._arrived:
            self.messages.append(data)
            self._arrived.notify_all()

    async def wait_for(self, last):
        """Everything received up to and including this message."""
        async with asyncio.timeout(3), self._arrived:
            await self._arrived.wait_for(lambda: last in self.messages)
        return self.messages


@pytest.fixture
def listen(connect):
    async def _listen(browser, event="message:new"):
        return Inbox(await connect(browser.cookies["access_token"]), event)

    return _listen


async def test_messages_arrive_live_on_every_device_of_both_people(
    chat, people, listen
):
    await with_key(chat, people)
    sahil, asha = people["sahil"], people["asha"]
    inboxes = [await listen(who) for who in (sahil, asha, asha)]

    sent = []
    for who in (sahil, asha, sahil):
        sent.append((await who.post(f"{chat}/messages", json=message())).json())

    for inbox in inboxes:
        assert await inbox.wait_for(sent[-1]) == sent


async def test_people_outside_the_chat_receive_nothing(chat, people, session, listen):
    await with_key(chat, people)
    sahil, asha, stranger = people.values()
    other = await make_dm(session, sahil, stranger)
    await sahil.post(f"{other}/keys", json=new_key(sahil, stranger))
    inbox = await listen(stranger)

    await sahil.post(f"{chat}/messages", json=message())
    # Sent afterwards, so anything wrongly delivered would arrive before it.
    theirs = (await sahil.post(f"{other}/messages", json=message())).json()

    assert await inbox.wait_for(theirs) == [theirs]


async def test_someone_removed_stops_receiving_at_once(
    chat, people, session, listen
):
    await with_key(chat, people)
    sahil, asha, stranger = people.values()
    other = await make_dm(session, asha, stranger)
    await asha.post(f"{other}/keys", json=new_key(asha, stranger))
    inbox = await listen(asha)
    before = (await sahil.post(f"{chat}/messages", json=message())).json()
    await inbox.wait_for(before)

    await session.execute(
        delete(ConversationMember).where(
            ConversationMember.conversation_id == uuid.UUID(chat.split("/")[-1]),
            ConversationMember.user_id == uuid.UUID(asha.user_id),
        )
    )
    await session.commit()
    await sahil.post(f"{chat}/keys", json=new_key(sahil, number=2))
    sent = await sahil.post(f"{chat}/messages", json=message(number=2))
    assert sent.status_code == 201
    last = (await stranger.post(f"{other}/messages", json=message())).json()

    assert await inbox.wait_for(last) == [before, last]


async def test_retries_and_refused_messages_are_not_delivered(chat, people, listen):
    await with_key(chat, people)
    sahil, asha = people["sahil"], people["asha"]
    inbox = await listen(asha)
    body = message()

    first = (await sahil.post(f"{chat}/messages", json=body)).json()
    await sahil.post(f"{chat}/messages", json=body)
    refused = [
        await sahil.post(f"{chat}/messages", json=message(number=2)),
        await sahil.post(f"{chat}/messages", json=message(nonce="short")),
        await people["stranger"].post(f"{chat}/messages", json=message()),
    ]
    assert [r.status_code for r in refused] == [409, 422, 404]
    last = (await sahil.post(f"{chat}/messages", json=message())).json()

    assert await inbox.wait_for(last) == [first, last]


async def read_by(browser, chat):
    """How far each member has read, as this person sees it."""
    listed = (await browser.get("/conversations")).json()
    members = next(c for c in listed if chat.endswith(c["id"]))["members"]
    return {m["username"]: m["last_read_message_id"] for m in members}


async def test_reading_is_remembered_and_only_moves_forward(chat, people):
    await with_key(chat, people)
    sahil, asha = people["sahil"], people["asha"]
    first, second = [
        (await sahil.post(f"{chat}/messages", json=message())).json()["id"]
        for _ in range(2)
    ]
    assert await read_by(sahil, chat) == {"sahil": None, "asha": None}

    # The last one is a slower device, reporting an older message late.
    for message_id in (first, second, first):
        body = {"message_id": message_id}
        assert (await asha.put(f"{chat}/read", json=body)).status_code == 204
    assert await read_by(sahil, chat) == {"sahil": None, "asha": second}


async def test_reading_needs_a_message_from_a_chat_of_mine(
    chat, people, session, client
):
    await with_key(chat, people)
    sahil, asha, stranger = people["sahil"], people["asha"], people["stranger"]
    sent = (await sahil.post(f"{chat}/messages", json=message())).json()["id"]
    other_chat = await make_dm(session, asha, stranger)

    async def status(browser, where, message_id):
        body = {"message_id": message_id}
        return (await browser.put(f"{where}/read", json=body)).status_code

    assert await status(stranger, chat, sent) == 404
    assert await status(client, chat, sent) == 401
    assert await status(asha, other_chat, sent) == 404
    assert await status(asha, chat, str(uuid.uuid4())) == 404
    assert await read_by(asha, chat) == {"sahil": None, "asha": None}


async def test_reading_is_told_live_only_to_the_chat_and_only_when_it_moves(
    chat, people, session, listen
):
    await with_key(chat, people)
    sahil, asha, stranger = people.values()
    other = await make_dm(session, asha, stranger)
    await asha.post(f"{other}/keys", json=new_key(asha, stranger))
    sent = [
        (await asha.post(f"{where}/messages", json=message())).json()["id"]
        for where in (chat, chat, other)
    ]
    inboxes = [await listen(who, "message:read") for who in (sahil, asha, stranger)]

    async def read(who, where, message_id):
        body = {"message_id": message_id}
        assert (await who.put(f"{where}/read", json=body)).status_code == 204
        return {
            "conversation_id": where.split("/")[-1],
            "user_id": who.user_id,
            "message_id": message_id,
        }

    first = await read(sahil, chat, sent[0])
    await read(sahil, chat, sent[0])
    second = await read(sahil, chat, sent[1])
    await read(sahil, chat, sent[0])
    elsewhere = await read(stranger, other, sent[2])

    assert await inboxes[0].wait_for(second) == [first, second]
    assert await inboxes[1].wait_for(elsewhere) == [first, second, elsewhere]
    assert await inboxes[2].wait_for(elsewhere) == [elsewhere]


async def test_deleting_wipes_the_message_for_everyone(chat, people, session, listen):
    await with_key(chat, people)
    sahil, asha = people["sahil"], people["asha"]
    body = message()
    sent = (await sahil.post(f"{chat}/messages", json=body)).json()
    inboxes = [await listen(who, "message:deleted") for who in (sahil, asha)]

    reply = await sahil.delete(f"{chat}/messages/{sent['id']}")

    assert reply.status_code == 200
    gone = reply.json()
    empty = {"nonce": None, "ciphertext": None, "signature": None}
    assert gone["deleted_at"] is not None
    assert gone == sent | empty | {"deleted_at": gone["deleted_at"]}
    for inbox in inboxes:
        assert await inbox.wait_for(gone) == [gone]
    assert (await asha.get(f"{chat}/messages")).json()["messages"] == [gone]
    assert (await asha.get("/conversations")).json()[0]["last_message"] == gone
    row = (
        await session.execute(
            select(Message.nonce, Message.ciphertext, Message.signature)
        )
    ).one()
    assert tuple(row) == (None, None, None)

    # Neither deleting again nor a late retry of sending brings anything back.
    again = await sahil.delete(f"{chat}/messages/{sent['id']}")
    retry = await sahil.post(f"{chat}/messages", json=body)
    assert again.json() == retry.json() == gone
    last = (await sahil.post(f"{chat}/messages", json=message())).json()
    last = (await sahil.delete(f"{chat}/messages/{last['id']}")).json()
    assert await inboxes[1].wait_for(last) == [gone, last]


async def test_only_the_writer_can_delete_a_message(chat, people, session):
    await with_key(chat, people)
    sahil, asha, stranger = people.values()
    other = await make_dm(session, sahil, stranger)
    sent = (await sahil.post(f"{chat}/messages", json=message())).json()

    refused = [
        await asha.delete(f"{chat}/messages/{sent['id']}"),
        await stranger.delete(f"{chat}/messages/{sent['id']}"),
        await sahil.delete(f"{other}/messages/{sent['id']}"),
        await sahil.delete(f"{chat}/messages/{uuid.uuid4()}"),
    ]

    assert [r.status_code for r in refused] == [403, 404, 404, 404]
    assert (await asha.get(f"{chat}/messages")).json()["messages"] == [sent]
