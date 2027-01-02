"""Which database a Python operator script opens, settled before it connects: target-database.js for the scripts that
open Postgres directly. tests/scripts/operator-scripts-target.test.js starts the scripts of both over the same cases.

sandbox and staging are told by their project. prod is not: its address is in no file of this repo, which is public, so
the operator types the host they mean (--confirm-host) and it has to be the host in the env file's DATABASE_URL. Refused
whatever is typed: an env file that names the closed project, and a test database under the name prod.

No connection is opened here: a script passes what connection_args returns to psycopg2.connect."""
import re

TEST_PROJECTS = {
    "sandbox": {"ref": "olvritwoqujtjvwfulbh", "host": "aws-0-ap-southeast-1.pooler.supabase.com"},
    "staging": {"ref": "rpqkekcfvumypldbejhp", "host": "aws-1-ap-south-1.pooler.supabase.com"},
}
TARGETS = ("prod", "sandbox", "staging")
# Closed: a write there reports success and changes nothing for anyone.
CLOSED_PROJECT = "ihzciabopbttygxxgrkm"
THIS_COMPUTER = ("127.0.0.1", "localhost", "::1")


def refuse(why):
    raise SystemExit(f"REFUSED: {why}. Nothing was read or written.")


def read_address(dsn):
    """DATABASE_URL in its parts, by the parser that connects, so the check and the connection read the same host. The
    parser's own error repeats the address, password included: it is not passed on."""
    import psycopg2
    from psycopg2.extensions import parse_dsn

    try:
        return parse_dsn(dsn)
    except psycopg2.Error:
        refuse("DATABASE_URL cannot be read as an address")


def project_at(at):
    """The Supabase project a Postgres address reaches: its own host, or the shared pooler, which goes by the user."""
    host, user = at.get("host", ""), at.get("user", "")
    own = re.fullmatch(r"db\.([a-z0-9]{20})\.supabase\.co", host)
    pooled = host.endswith(".pooler.supabase.com") and re.fullmatch(r"\w+\.([a-z0-9]{20})", user)
    return (own or pooled)[1] if own or pooled else None


def connection_args(target, env, confirm_host=None):
    """The arguments for psycopg2.connect, once the env file is known to hold the database the operator named.

    DATABASE_URL is what connects. For sandbox and staging it may be left out: then it is the project's pooler, with
    SUPABASE_DB_PASSWORD."""
    dsn = env.get("DATABASE_URL")
    addresses = f"{env.get('SUPABASE_URL', '')} {dsn or ''}".lower()
    if CLOSED_PROJECT in addresses:
        refuse("this env file is out of date: the database at its address is closed. Get the current file")
    named = [name for name, project in TEST_PROJECTS.items() if project["ref"] in addresses]
    if named != ([] if target == "prod" else [target]):
        has = " and ".join(f"the {name} database" for name in named) or "no database this check knows"
        refuse(f"you named {target}, but the env file has {has}")

    if target != "prod":
        want = TEST_PROJECTS[target]
        if not dsn:
            return {"host": want["host"], "port": 5432, "user": f"postgres.{want['ref']}",
                    "password": env["SUPABASE_DB_PASSWORD"], "dbname": "postgres"}
        if project_at(read_address(dsn)) != want["ref"]:
            refuse(f"you named {target}, but DATABASE_URL is not its database")
        return {"dsn": dsn}

    if not dsn:
        refuse("prod needs DATABASE_URL in the env file, the address of its Postgres")
    at = read_address(dsn)
    host = at.get("host", "").lower()
    if not host:
        refuse("DATABASE_URL names no host")
    if host in THIS_COMPUTER and env.get("NODE_ENV", "").strip().lower() != "production":
        refuse("you named prod, but DATABASE_URL is this computer's database")
    has = f"{host}:{at['port']}" if at.get("port") else host
    typed = (confirm_host or "").strip().lower()
    if not typed:
        refuse(f"for prod, type the host you mean as well: --confirm-host <host>. The env file has {has}")
    if typed not in (host, has):
        refuse(f"you typed {typed}, the env file has {has}")
    return {"dsn": dsn}
