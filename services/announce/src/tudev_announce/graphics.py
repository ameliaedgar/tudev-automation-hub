"""Branded PNG flyer generator for TUDev (Temple University).

Uses official TUDev brand guidelines:
  - Cherry Red (#A41E35), Deep Cherry (#621220), Charcoal (#222222), White (#FFFFFF)
  - Official TUDev logo from tudev/assets (og_logo_white.png)
  - Roboto typography (falls back cleanly to DejaVu Sans / Liberation Sans if absent)

Generates three production-ready formats from one AnnouncementEvent:
  1. Instagram Feed Square (1080 x 1080)
  2. Instagram Story (1080 x 1920)
  3. Website / Discord Banner (1200 x 630)
"""

from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from PIL import Image, ImageDraw, ImageFont

from tudev_announce.config import AnnounceConfig, repo_root
from tudev_announce.models import AnnouncementEvent, EventType
from tudev_announce.templates import EVENT_TYPE_BADGES

ROBOTO_SEARCH_DIRS = [
    Path("/usr/share/fonts/truetype/roboto/unhinted/RobotoTTF"),
    Path("/usr/share/fonts/truetype/roboto"),
    Path("/usr/share/fonts/truetype/liberation"),
    Path("/usr/share/fonts/truetype/dejavu"),
]


@dataclass(frozen=True)
class GraphicOutputs:
    square_path: Path
    story_path: Path
    banner_path: Path


def _hex_to_rgb(hex_color: str) -> tuple[int, int, int]:
    cleaned = hex_color.strip().lstrip("#")
    return (int(cleaned[0:2], 16), int(cleaned[2:4], 16), int(cleaned[4:6], 16))


def _find_font_path(weight: str) -> Path | None:
    candidates_by_weight = {
        "black": ["Roboto-Black.ttf", "Roboto-Bold.ttf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf"],
        "bold": ["Roboto-Bold.ttf", "LiberationSans-Bold.ttf", "DejaVuSans-Bold.ttf"],
        "medium": ["Roboto-Medium.ttf", "Roboto-Regular.ttf", "LiberationSans-Regular.ttf", "DejaVuSans.ttf"],
        "regular": ["Roboto-Regular.ttf", "LiberationSans-Regular.ttf", "DejaVuSans.ttf"],
    }
    names = candidates_by_weight.get(weight, candidates_by_weight["regular"])
    for directory in ROBOTO_SEARCH_DIRS:
        if not directory.exists():
            continue
        for name in names:
            candidate = directory / name
            if candidate.exists():
                return candidate
    return None


def _load_font(weight: str, size: int) -> ImageFont.FreeTypeFont | ImageFont.ImageFont:
    path = _find_font_path(weight)
    if path is not None:
        return ImageFont.truetype(str(path), size=size)
    return ImageFont.load_default()


def _wrap_text(
    draw: ImageDraw.ImageDraw,
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    max_width: int,
    max_lines: int = 4,
) -> list[str]:
    words = text.split()
    if not words:
        return []
    lines: list[str] = []
    current = words[0]
    for word in words[1:]:
        trial = f"{current} {word}"
        bbox = draw.textbbox((0, 0), trial, font=font)
        if bbox[2] - bbox[0] <= max_width:
            current = trial
        else:
            lines.append(current)
            current = word
            if len(lines) >= max_lines - 1:
                break
    lines.append(current)
    if len(lines) > max_lines:
        lines = lines[:max_lines]
    # Ellipsize last line if text was truncated
    reconstructed = " ".join(lines)
    if len(reconstructed) < len(" ".join(words)) and lines:
        last = lines[-1]
        while last and (draw.textbbox((0, 0), last + "...", font=font)[2] > max_width):
            last = last[:-1].rstrip()
        lines[-1] = (last or lines[-1][:12]) + "..."
    return lines


def _draw_subtle_grid(
    img: Image.Image,
    line_color: tuple[int, int, int, int],
    step: int = 48,
) -> None:
    overlay = Image.new("RGBA", img.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    w, h = img.size
    for x in range(0, w, step):
        draw.line([(x, 0), (x, h)], fill=line_color, width=1)
    for y in range(0, h, step):
        draw.line([(0, y), (w, y)], fill=line_color, width=1)
    img.alpha_composite(overlay)


def _draw_gradient_bg(
    size: tuple[int, int],
    top_hex: str,
    bottom_hex: str,
) -> Image.Image:
    w, h = size
    r1, g1, b1 = _hex_to_rgb(top_hex)
    r2, g2, b2 = _hex_to_rgb(bottom_hex)
    base = Image.new("RGBA", (w, h))
    draw = ImageDraw.Draw(base)
    for y in range(h):
        t = y / max(h - 1, 1)
        r = int(r1 + (r2 - r1) * t)
        g = int(g1 + (g2 - g1) * t)
        b = int(b1 + (b2 - b1) * t)
        draw.line([(0, y), (w, y)], fill=(r, g, b, 255))
    return base


def _paste_logo(canvas: Image.Image, x: int, y: int, target_height: int) -> int:
    logo_path = repo_root() / "assets" / "logos" / "og_logo_white.png"
    if not logo_path.exists():
        return 0
    logo = Image.open(logo_path).convert("RGBA")
    scale = target_height / max(logo.height, 1)
    new_w = max(1, int(logo.width * scale))
    resized = logo.resize((new_w, target_height), Image.Resampling.LANCZOS)
    canvas.alpha_composite(resized, dest=(x, y))
    return new_w


def _draw_pill(
    canvas: Image.Image,
    x: int,
    y: int,
    text: str,
    font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    fill: tuple[int, int, int, int],
    text_color: tuple[int, int, int, int],
    pad_x: int = 22,
    pad_y: int = 11,
    outline: tuple[int, int, int, int] | None = None,
) -> tuple[int, int]:
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    bbox = draw.textbbox((0, 0), text, font=font)
    tw = bbox[2] - bbox[0]
    th = bbox[3] - bbox[1]
    w = tw + pad_x * 2
    h = th + pad_y * 2
    draw.rounded_rectangle(
        [(x, y), (x + w, y + h)],
        radius=h // 2,
        fill=fill,
        outline=outline,
        width=2 if outline else 0,
    )
    draw.text((x + pad_x, y + pad_y - bbox[1]), text, font=font, fill=text_color)
    canvas.alpha_composite(overlay)
    return w, h


def _draw_info_card(
    canvas: Image.Image,
    rect: tuple[int, int, int, int],
    rows: list[tuple[str, str]],
    label_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    value_font: ImageFont.FreeTypeFont | ImageFont.ImageFont,
    accent_rgb: tuple[int, int, int],
    line_height: int = 36,
    max_lines_per_row: int = 2,
) -> None:
    overlay = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    draw = ImageDraw.Draw(overlay)
    x0, y0, x1, y1 = rect
    draw.rounded_rectangle(
        [(x0, y0), (x1, y1)],
        radius=22,
        fill=(18, 18, 22, 232),
        outline=(255, 255, 255, 48),
        width=2,
    )
    # Left cherry accent bar
    draw.rounded_rectangle(
        [(x0, y0 + 20), (x0 + 8, y1 - 20)],
        radius=4,
        fill=(*accent_rgb, 255),
    )

    inner_x = x0 + 32
    max_w = (x1 - x0) - 56
    cursor_y = y0 + 24
    for idx, (label, value) in enumerate(rows):
        if cursor_y > y1 - 40:
            break
        draw.text((inner_x, cursor_y), label.upper(), font=label_font, fill=(224, 158, 168, 255))
        cursor_y += 26
        wrapped = _wrap_text(draw, value, value_font, max_w, max_lines=max_lines_per_row)
        for line in wrapped:
            draw.text((inner_x, cursor_y), line, font=value_font, fill=(255, 255, 255, 255))
            cursor_y += line_height
        if idx < len(rows) - 1:
            cursor_y += 12
    canvas.alpha_composite(overlay)


def _accent_palette(event_type: EventType, config: AnnounceConfig) -> tuple[str, str]:
    if event_type == EventType.COLLAB:
        return ("#7A1830", "#1E1420")
    if event_type == EventType.PARTNER_EVENT:
        return ("#2C2230", "#16161A")
    return (config.branding.cherry_red, config.branding.deep_cherry)


def _info_rows(event: AnnouncementEvent) -> list[tuple[str, str]]:
    rows: list[tuple[str, str]] = []
    if event.event_type != EventType.RECAP:
        rows.append(("When", event.formatted_date_time()))
        if event.location:
            rows.append(("Where", event.location))
    if event.partner_org:
        rows.append(("Partner", event.partner_org))
    if event.speaker:
        rows.append(("Presenter", event.speaker))
    if event.food_or_notes and len(rows) < 4:
        rows.append(("Good to Know", event.food_or_notes))
    return rows[:4]


def render_square_flyer(
    event: AnnouncementEvent, config: AnnounceConfig, out_path: Path
) -> Path:
    """Render 1080x1080 Instagram Feed Square flyer."""
    top_hex, bottom_hex = _accent_palette(event.event_type, config)
    canvas = _draw_gradient_bg((1080, 1080), top_hex, "#191518")
    _draw_subtle_grid(canvas, (255, 255, 255, 16), step=54)

    # Decorative geometric glow circle top-right
    accent_layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    adraw = ImageDraw.Draw(accent_layer)
    cherry = _hex_to_rgb(config.branding.cherry_red)
    adraw.ellipse([(760, -140), (1240, 340)], fill=(*cherry, 95))
    adraw.ellipse([(830, -70), (1170, 270)], outline=(255, 255, 255, 38), width=2)
    canvas.alpha_composite(accent_layer)

    draw = ImageDraw.Draw(canvas)
    _, badge_text = EVENT_TYPE_BADGES[event.event_type]

    # Header: Logo + Brand label + Event type pill
    margin = 72
    logo_w = _paste_logo(canvas, margin, 64, target_height=58)
    brand_font = _load_font("bold", 26)
    sub_brand_font = _load_font("regular", 18)
    text_x = margin + (logo_w + 18 if logo_w else 0)
    draw.text((text_x, 66), "TUDev", font=brand_font, fill=(255, 255, 255, 255))
    draw.text((text_x, 97), "TEMPLE UNIVERSITY", font=sub_brand_font, fill=(235, 220, 224, 220))

    pill_font = _load_font("bold", 20)
    pill_bbox = draw.textbbox((0, 0), badge_text, font=pill_font)
    pill_w = (pill_bbox[2] - pill_bbox[0]) + 44
    _draw_pill(
        canvas,
        1080 - margin - pill_w,
        72,
        badge_text,
        pill_font,
        fill=(18, 18, 22, 165),
        text_color=(255, 255, 255, 255),
        outline=(255, 255, 255, 95),
    )

    # Title block
    title_font = _load_font("black", 62)
    title_lines = _wrap_text(draw, event.title, title_font, max_width=1080 - margin * 2, max_lines=3)
    y = 186
    for line in title_lines:
        draw.text((margin, y), line, font=title_font, fill=(255, 255, 255, 255))
        y += 74

    # Subtitle / description excerpt
    sub_text = event.subtitle or event.description
    sub_font = _load_font("regular", 28)
    sub_lines = _wrap_text(draw, sub_text, sub_font, max_width=1080 - margin * 2, max_lines=3)
    y += 14
    for line in sub_lines:
        draw.text((margin, y), line, font=sub_font, fill=(238, 232, 234, 235))
        y += 38

    # Details card
    card_top = max(y + 32, 540)
    card_bottom = 964
    _draw_info_card(
        canvas,
        (margin, card_top, 1080 - margin, card_bottom),
        _info_rows(event),
        label_font=_load_font("bold", 18),
        value_font=_load_font("medium", 27),
        accent_rgb=cherry,
    )

    # Footer bar
    footer_font = _load_font("medium", 21)
    draw.text(
        (margin, 998),
        f"{config.club.website_url.replace('https://', '')}  •  IG {config.club.instagram_handle}  •  Open to all majors",
        font=footer_font,
        fill=(220, 212, 215, 215),
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, format="PNG", optimize=True)
    return out_path


def render_story_flyer(
    event: AnnouncementEvent, config: AnnounceConfig, out_path: Path
) -> Path:
    """Render 1080x1920 Instagram Story flyer (safe margins for IG UI chrome)."""
    top_hex, _ = _accent_palette(event.event_type, config)
    canvas = _draw_gradient_bg((1080, 1920), top_hex, "#141216")
    _draw_subtle_grid(canvas, (255, 255, 255, 14), step=60)

    accent_layer = Image.new("RGBA", canvas.size, (0, 0, 0, 0))
    adraw = ImageDraw.Draw(accent_layer)
    cherry = _hex_to_rgb(config.branding.cherry_red)
    adraw.ellipse([(-180, 1420), (420, 2020)], fill=(*cherry, 85))
    adraw.ellipse([(720, -100), (1240, 420)], fill=(*cherry, 95))
    canvas.alpha_composite(accent_layer)

    draw = ImageDraw.Draw(canvas)
    _, badge_text = EVENT_TYPE_BADGES[event.event_type]
    margin = 84

    # Top safe zone starts at y=220 (below Instagram story chrome)
    logo_w = _paste_logo(canvas, margin, 220, target_height=74)
    brand_font = _load_font("bold", 34)
    sub_brand_font = _load_font("regular", 21)
    tx = margin + (logo_w + 22 if logo_w else 0)
    draw.text((tx, 224), "TUDev", font=brand_font, fill=(255, 255, 255, 255))
    draw.text((tx, 265), "TEMPLE UNIVERSITY", font=sub_brand_font, fill=(235, 220, 224, 220))

    _draw_pill(
        canvas,
        margin,
        348,
        badge_text,
        _load_font("bold", 24),
        fill=(18, 18, 22, 165),
        text_color=(255, 255, 255, 255),
        pad_x=28,
        pad_y=14,
        outline=(255, 255, 255, 95),
    )

    title_font = _load_font("black", 76)
    title_lines = _wrap_text(draw, event.title, title_font, max_width=1080 - margin * 2, max_lines=4)
    y = 446
    for line in title_lines:
        draw.text((margin, y), line, font=title_font, fill=(255, 255, 255, 255))
        y += 90

    desc_font = _load_font("regular", 34)
    desc_lines = _wrap_text(
        draw,
        event.subtitle or event.description,
        desc_font,
        max_width=1080 - margin * 2,
        max_lines=4,
    )
    y += 22
    for line in desc_lines:
        draw.text((margin, y), line, font=desc_font, fill=(238, 232, 234, 235))
        y += 48

    if event.highlights:
        y += 26
        bullet_font = _load_font("medium", 28)
        for item in event.highlights[:3]:
            b_lines = _wrap_text(draw, f"• {item}", bullet_font, max_width=1080 - margin * 2, max_lines=2)
            for bl in b_lines:
                draw.text((margin, y), bl, font=bullet_font, fill=(255, 240, 242, 240))
                y += 38
            y += 8

    card_top = max(y + 40, 1140)
    card_bottom = 1620
    _draw_info_card(
        canvas,
        (margin, card_top, 1080 - margin, card_bottom),
        _info_rows(event),
        label_font=_load_font("bold", 20),
        value_font=_load_font("medium", 31),
        accent_rgb=cherry,
        line_height=40,
    )

    # Bottom CTA pill above IG reply bar safe zone
    cta_text = "RSVP & DETAILS AT TUDEV.ORG/EVENTS"
    cta_font = _load_font("bold", 24)
    _draw_pill(
        canvas,
        margin,
        1678,
        cta_text,
        cta_font,
        fill=(*cherry, 255),
        text_color=(255, 255, 255, 255),
        pad_x=30,
        pad_y=16,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, format="PNG", optimize=True)
    return out_path


def render_banner_flyer(
    event: AnnouncementEvent, config: AnnounceConfig, out_path: Path
) -> Path:
    """Render 1200x630 landscape banner for tudev.org Directus CMS & Discord embeds."""
    top_hex, _ = _accent_palette(event.event_type, config)
    canvas = _draw_gradient_bg((1200, 630), top_hex, "#1A1519")
    _draw_subtle_grid(canvas, (255, 255, 255, 16), step=48)

    cherry = _hex_to_rgb(config.branding.cherry_red)
    draw = ImageDraw.Draw(canvas)
    _, badge_text = EVENT_TYPE_BADGES[event.event_type]

    margin = 52
    left_w = 605

    logo_w = _paste_logo(canvas, margin, 46, target_height=48)
    tx = margin + (logo_w + 16 if logo_w else 0)
    draw.text((tx, 48), "TUDev", font=_load_font("bold", 24), fill=(255, 255, 255, 255))
    draw.text((tx, 75), "TEMPLE UNIVERSITY", font=_load_font("regular", 15), fill=(235, 220, 224, 215))

    _draw_pill(
        canvas,
        margin,
        122,
        badge_text,
        _load_font("bold", 17),
        fill=(18, 18, 22, 165),
        text_color=(255, 255, 255, 255),
        pad_x=18,
        pad_y=9,
        outline=(255, 255, 255, 95),
    )

    title_font = _load_font("black", 48)
    title_lines = _wrap_text(draw, event.title, title_font, max_width=left_w, max_lines=3)
    y = 186
    for line in title_lines:
        draw.text((margin, y), line, font=title_font, fill=(255, 255, 255, 255))
        y += 58

    sub_font = _load_font("regular", 22)
    sub_lines = _wrap_text(draw, event.subtitle or event.description, sub_font, max_width=left_w, max_lines=3)
    y += 14
    for line in sub_lines:
        draw.text((margin, y), line, font=sub_font, fill=(238, 232, 234, 235))
        y += 30

    draw.text(
        (margin, 568),
        f"tudev.org/events  •  {config.club.instagram_handle}  •  Open to all Temple students",
        font=_load_font("medium", 18),
        fill=(220, 212, 215, 210),
    )

    # Right-side details card (wider for zero truncation)
    _draw_info_card(
        canvas,
        (700, 52, 1152, 578),
        _info_rows(event),
        label_font=_load_font("bold", 15),
        value_font=_load_font("medium", 21),
        accent_rgb=cherry,
        line_height=29,
        max_lines_per_row=3,
    )

    out_path.parent.mkdir(parents=True, exist_ok=True)
    canvas.convert("RGB").save(out_path, format="PNG", optimize=True)
    return out_path


def generate_event_graphics(
    event: AnnouncementEvent,
    config: AnnounceConfig,
    output_dir: Path,
) -> GraphicOutputs:
    """Generate Square (1080x1080), Story (1080x1920), and Banner (1200x630) PNG flyers."""
    output_dir.mkdir(parents=True, exist_ok=True)
    square = render_square_flyer(event, config, output_dir / "flyer_instagram_square_1080x1080.png")
    story = render_story_flyer(event, config, output_dir / "flyer_instagram_story_1080x1920.png")
    banner = render_banner_flyer(event, config, output_dir / "flyer_web_discord_banner_1200x630.png")
    return GraphicOutputs(square_path=square, story_path=story, banner_path=banner)
