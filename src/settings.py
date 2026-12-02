import os
from pathlib import Path

from pydantic import Field, field_validator
from pydantic_settings import BaseSettings, SettingsConfigDict

from src.accounts import normalize_login
from src.config_errors import load_settings_or_exit
from src.mirror import parse_credentials
from src.render import LOGO_TYPES


class Settings(BaseSettings):
    # The login of the hub's admin, without a default: if HUB_ADMIN is missing
    # from the environment, Settings() fails at startup. The admin is an account
    # like any other (`src/accounts.py`) that may do everything and is the only
    # one who starts projects and makes accounts. Every start makes the account
    # if it is not there and, while it has no password of its own, prints a
    # one-time one to stderr — unless it is bound to a Google account on a hub
    # with Google set up. Anybody else comes in with an account the admin
    # made; MIRROR_CREDENTIALS below is only for going out.
    hub_admin: str = Field(min_length=1)

    @field_validator("hub_admin")
    @classmethod
    def _check_hub_admin(cls, value):
        login = normalize_login(value)
        if login is None:
            raise ValueError(f"HUB_ADMIN {value!r} is not a valid login")
        return login

    # The OAuth client of this hub at Google: both set turns on `Sign in with
    # Google` for the accounts the admin made (`src/googleauth.py`), neither
    # leaves the hub as it is. One without the other is a mistake in the stack,
    # not a hub that happens to have no Google. A blank value is "not set", like
    # KICAD_URL below. The check sits on the second field, so the error names it.
    google_client_id: str | None = None
    google_client_secret: str | None = Field(default=None, validate_default=True)

    @field_validator("google_client_id")
    @classmethod
    def _blank_google_client_id_is_none(cls, value):
        return value or None

    @field_validator("google_client_secret")
    @classmethod
    def _google_client_pair(cls, value, info):
        value = value or None
        if (value is None) != (info.data.get("google_client_id") is None):
            raise ValueError(
                "set both GOOGLE_CLIENT_ID and GOOGLE_CLIENT_SECRET, or neither")
        return value

    @property
    def google_enabled(self) -> bool:
        return self.google_client_id is not None

    # The KiCad sidecar (kicadsvc/, src/kicadcli.py), e.g. http://kicad:8080 on
    # the stack's internal network: it exports the boards builds place and the
    # `.glb` documents the hub makes. Optional: without it the hub runs without
    # its KiCad service, and only a model that loads a board or a listed `.glb`
    # the hub would have to make fails.
    kicad_url: str | None = None

    @field_validator("kicad_url")
    @classmethod
    def _blank_kicad_url_is_none(cls, value):
        # `KICAD_URL: ""` in a stack means no service as well, so builds and
        # documents read one "none" instead of an empty address.
        return value or None

    # The operator's own branding. HUB_NAME replaces the word "hammerola" and
    # HUB_LOGO (a path INSIDE the container, normally a file bind-mounted from
    # the host) replaces the mark, wherever the hub shows them; with either set
    # the front page and the login screen add a "Powered by hammerola" line.
    hub_name: str | None = None
    hub_logo: str | None = None

    @field_validator("hub_name")
    @classmethod
    def _clean_hub_name(cls, value):
        return (value or "").strip() or None

    @field_validator("hub_logo")
    @classmethod
    def _check_hub_logo(cls, value):
        if not value or not value.strip():
            return None
        path = Path(value)
        if not path.is_file():
            raise ValueError(f"HUB_LOGO {value!r} is not an existing file")
        if path.suffix.lower() not in LOGO_TYPES:
            raise ValueError(
                f"HUB_LOGO {value!r} must end in one of "
                + " ".join(sorted(LOGO_TYPES)))
        return value

    # Two interface features the operator opts into; unset means off. Off, the
    # page hides the button, and without primitives it also neither reads nor
    # writes the project's stored proposal; the API behind both stays as it is.
    # ENABLE_PRIMITIVES turns on "Add primitive" (rough boxes, cylinders and
    # spheres added to the scene); ENABLE_FILES turns on the Files window.
    enable_primitives: bool = False
    enable_files: bool = False

    # The tokens of the forges that hold the projects' backup copies
    # (src/mirror.py): one entry per forge, `https://<login>:<token>@<host[:port]>`
    # as git-credentials writes it, separated by spaces or line breaks. A second
    # secret, but only for going OUT: changing anything on the hub still takes
    # an account's token alone. Optional: without it the hub sends no copies
    # and ignores the `mirror` key of project.json.
    mirror_credentials: str | None = None

    @field_validator("mirror_credentials")
    @classmethod
    def _check_mirror_credentials(cls, value):
        if not value or not value.strip():
            return None
        parse_credentials(value)
        return value

    # Listening socket. No default host/port would be hostile: neither depends on
    # the deployment — Traefik reaches the container on the compose network.
    host: str = "0.0.0.0"
    port: int = Field(default=8000, ge=1, le=65535)

    # All mutable state lives under data/ (a docker volume in production). Assets
    # and templates deliberately live OUTSIDE it: the volume would shadow them.
    data_dir: str = "data"

    # No retention setting: nothing published is ever deleted (SPEC 5.3, 7.3),
    # so there is no window to configure.

    # -- ceilings on the comment endpoint (SPEC 7A.4) --------------------------
    # Not secrets, so they get defaults. All of them bound size: how much work
    # one body makes the hub do, and what it hands back on the same origin as
    # every project's builds. There is deliberately no rate limit and no count
    # ceiling: writing a comment takes an account with `write` on the project,
    # which can already delete it, and comments are kept like everything else
    # (SPEC 5.3).

    # The comment body. Long enough for a paragraph of "the bracket fouls the
    # standoff on the left", far short of a novel.
    comment_max_text_chars: int = Field(default=4000, ge=1)

    # One attachment: the uploaded photo, or the viewer's own render of the
    # frame. A build has no size ceiling and this one does, on purpose — a
    # build is geometry that goes through the archive rules and into a build
    # directory; this is a phone photo that the hub stores as it arrived and
    # hands back on the same origin.
    comment_max_photo_bytes: int = Field(default=8 * 1024 * 1024, ge=1)

    # The whole multipart body. Must leave room for a photo AND a render AND the
    # JSON field AND multipart framing, so it is not simply the photo ceiling:
    # it is checked against Content-Length BEFORE a byte is read, which is what
    # makes it the ceiling that actually saves the work.
    comment_max_body_bytes: int = Field(default=20 * 1024 * 1024, ge=1)

    # Ceiling on the body of a stored proposal (`POST /api/v1/proposals/<pid>`).
    # Not a secret, so it has a default, and it is about SIZE like the three
    # above: an unbounded parse and an unbounded store are not made safe by the
    # credential in front of them.
    #
    # FAR SMALLER THAN A COMMENT'S, and the reason is what the two bodies carry.
    # A comment's ceiling has to clear a phone photo AND the viewer's render of
    # the frame; a proposal is a few dozen lines of numbers — the document the
    # browser holds and the aligned text it renders off it — with no image in it
    # anywhere. 256 KiB is orders of magnitude more than the panel can produce
    # by hand and still small enough that the parse is free.
    proposal_max_body_bytes: int = Field(default=256 * 1024, ge=1)

    log_level: str = "INFO"

    model_config = SettingsConfigDict(env_file=".env", extra="ignore")


# What the operator hands to the builds and to `published()` on purpose: every
# variable of the hub's environment that starts with this prefix, under the same
# name. A hub's own secrets are not named like that, so nothing reaches a model
# that was not meant to (SPEC 7.5).
BUILD_ENV_PREFIX = "BUILD_ENV_"


def build_environment(environ=os.environ) -> dict:
    """The `BUILD_ENV_` variables of `environ`: what `child_environment` adds
    to a build's environment."""
    return {name: value for name, value in environ.items()
            if name.startswith(BUILD_ENV_PREFIX)}


# Build settings with clear startup errors: a missing/invalid variable prints a
# readable message naming the env var and exits, instead of a raw pydantic
# traceback. The same helper is reused by any other entrypoint (e.g. an MCP server).
settings = load_settings_or_exit(Settings)
