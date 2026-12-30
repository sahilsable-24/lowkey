# LowKey

Keep it lowkey. A real-time messaging app for the few people who matter.

Status: in development.

## Where things are

```
backend/                 The server: accounts, messages and the database
  app/
    main.py              Starts everything
    routers/             What the website can ask for: sign-up, login, chats, friends, groups
    services/            How it works behind the scenes: login passes, limits, live messages
    models/              The database tables
    schemas/             The exact shape of what goes in and out
    core/                Settings and connections to the database and Redis
    dependencies.py      The "is this person logged in?" check
  migrations/versions/   Every change ever made to the database tables
  tests/
    accounts/            Sign-up, login, logout, limits
    chat/                Messages and the live connection
    friends/             Friend requests and blocking
    groups/              Groups and their invite links

frontend/                The website
  app/                   The pages; each folder is a web address
    (auth)/              Login and sign-up
    chats/               The chat screen, after logging in
    join/                Where an invite link leads
    globals.css          Colours and text styles
  components/
    ui/                  Buttons, text boxes and pop-up boxes
    auth/                Password checklist, recovery key
    chat/                Chat list, open chat, message box, avatars
    friends/             Friend requests and blocking
    groups/              Creating a group, its key ring, its people and invite links
    brand/               Logo and "keep it lowkey"
  lib/
    api/                 Talking to the server
    crypto/              Locking and unlocking messages and keys
    password.ts          Password rules
  tests/                 Checks for locking, the safety code, remembered keys and invite links

compose.yml              Runs the database and Redis on your computer, and a proxy for trying two servers
```
