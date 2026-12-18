"""Channel fan-out adapters for TUDev multi-channel announcements."""

from tudev_announce.channels.calendar_channel import publish_calendar
from tudev_announce.channels.directus_channel import publish_directus
from tudev_announce.channels.discord_channel import publish_discord
from tudev_announce.channels.gmail_channel import publish_gmail
from tudev_announce.channels.instagram_channel import publish_instagram

__all__ = [
    "publish_calendar",
    "publish_directus",
    "publish_discord",
    "publish_gmail",
    "publish_instagram",
]
