"""Generate TEXT2KV launcher artwork using only the Python standard library.

Run from the project root: py -3 tools/design_app_icon.py
This edits artwork only; it never builds, signs, uploads, or deploys the app.
"""
from pathlib import Path
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
RES = ROOT / "app/src/main/res"
ANDROID = "http://schemas.android.com/apk/res/android"

# All meaningful artwork fits inside the centered circular 66dp safe zone.
# The folded sheet conveys text; the paired brackets convey key/value data.
ART = [
    ("#061D28", "M39,32H64L77,45V75Q77,81 71,81H39Q33,81 33,75V38Q33,32 39,32Z"),
    ("#75E2C4", "M38,28H62L75,41V72Q75,78 69,78H38Q32,78 32,72V34Q32,28 38,28Z"),
    ("#B9F7E4", "M62,28V36Q62,41 67,41H75Z"),
    ("#123342", "M42,39H54Q56,39 56,41Q56,43 54,43H42Q40,43 40,41Q40,39 42,39Z"),
    ("#123342", "M42,47H59Q61,47 61,49Q61,51 59,51H42Q40,51 40,49Q40,47 42,47Z"),
    ("#123342", "M46,55L39,62L46,69L49,66L45,62L49,58Z"),
    ("#123342", "M61,55L68,62L61,69L58,66L62,62L58,58Z"),
    ("#123342", "M54,58A2,2 0,1 0,54,62A2,2 0,1 0,54,58Z M54,65A2,2 0,1 0,54,69A2,2 0,1 0,54,65Z"),
]
SHEET = ART[1][1]
DETAILS = " ".join(path for _, path in ART[3:])


def write(relative, content):
    target = ROOT / relative
    target.parent.mkdir(parents=True, exist_ok=True)
    with target.open("w", encoding="utf-8", newline="\n") as stream:
        stream.write(content + "\n")
    ET.parse(str(target))  # Reject malformed XML/SVG before declaring success.
    print(relative)


def vector(paths, size=108):
    elements = "\n".join(
        '    <path android:fillColor="{}" android:pathData="{}" />'.format(color, path)
        for color, path in paths
    )
    return ('<?xml version="1.0" encoding="utf-8"?>\n'
            '<vector xmlns:android="{}" android:width="{}dp" android:height="{}dp" '
            'android:viewportWidth="108" android:viewportHeight="108">\n{}\n</vector>'
            .format(ANDROID, size, size, elements))


def main():
    background = [("#123342", "M0,0H108V108H0Z")]
    write("app/src/main/res/drawable/ic_launcher_background.xml", vector(background))
    write("app/src/main/res/drawable/ic_launcher_foreground.xml", vector(ART))
    # A true cut-out silhouette, not a solid page: brackets and text remain visible
    # when Android replaces all painted pixels with the user's theme color.
    monochrome = ('<?xml version="1.0" encoding="utf-8"?>\n'
                  '<vector xmlns:android="{}" android:width="108dp" android:height="108dp" '
                  'android:viewportWidth="108" android:viewportHeight="108">\n'
                  '    <path android:fillColor="#FFFFFF" android:fillType="evenOdd" '
                  'android:pathData="{} {}" />\n</vector>'.format(ANDROID, SHEET, DETAILS))
    write("app/src/main/res/drawable/ic_launcher_monochrome.xml", monochrome)
    # Preserve the old drawable resource as a matching fallback for other callers.
    write("app/src/main/res/drawable/ic_launcher.xml", vector(background + ART, size=48))
    for qualifier in ("v26", "v33"):
        mono = ('\n    <monochrome android:drawable="@drawable/ic_launcher_monochrome" />'
                if qualifier == "v33" else "")
        write("app/src/main/res/mipmap-anydpi-{}/ic_launcher.xml".format(qualifier),
              '<?xml version="1.0" encoding="utf-8"?>\n'
              '<adaptive-icon xmlns:android="{}">\n'
              '    <background android:drawable="@drawable/ic_launcher_background" />\n'
              '    <foreground android:drawable="@drawable/ic_launcher_foreground" />{}\n'
              '</adaptive-icon>'.format(ANDROID, mono))

    paths = "\n".join('<path fill="{}" d="{}"/>'.format(c, p) for c, p in ART)
    definitions = ('<defs><g id="mark">' + paths + '</g>'
                   '<g id="art"><path fill="#123342" d="M0,0H108V108H0Z"/>'
                   '<use href="#mark"/></g>'
                   '<clipPath id="squircle"><rect width="108" height="108" rx="25"/></clipPath>'
                   '<clipPath id="circle"><circle cx="54" cy="54" r="54"/></clipPath>'
                   '<clipPath id="rounded"><rect width="108" height="108" rx="15"/></clipPath>'
                   '<g id="mono"><path fill="#D8F3E8" fill-rule="evenodd" d="' + SHEET + ' ' + DETAILS + '"/></g></defs>')
    write("docs/design/app-icon.svg",
          '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 108 108" role="img" '
          'aria-labelledby="title"><title id="title">TEXT2KV — Mint Fold launcher icon</title>'
          + definitions + '<g clip-path="url(#squircle)"><use href="#art"/></g></svg>')
    cards = []
    for x, mask, label in [(64, "squircle", "Squircle"), (320, "circle", "Circle"), (576, "rounded", "Rounded")]:
        cards.append('<g transform="translate({},150) scale(1.8)" clip-path="url(#{})"><use href="#art"/></g>'
                     '<text x="{}" y="382" class="label">{}</text>'.format(x, mask, x + 97, label))
    write("docs/design/app-icon-preview.svg",
          '<svg xmlns="http://www.w3.org/2000/svg" width="920" height="620" viewBox="0 0 920 620" '
          'role="img" aria-labelledby="title desc"><title id="title">TEXT2KV / Mint Fold</title>'
          '<desc id="desc">Original folded document with key-value brackets. Adaptive masks, small sizes and themed silhouette.</desc>'
          + definitions + '<style>text{font-family:Arial,sans-serif;fill:#153543}.label{font-size:15px;text-anchor:middle;fill:#547069}</style>'
          '<rect width="920" height="620" rx="28" fill="#F3F6F2"/>'
          '<text x="64" y="66" font-size="32" font-weight="700">TEXT2KV / Mint Fold</text>'
          '<text x="64" y="100" font-size="16">Text meets key-value. Quiet, local-first, unmistakably yours.</text>'
          + ''.join(cards)
          + '<text x="64" y="445" font-size="15">SMALL SIZES</text>'
          '<g transform="translate(64,470) scale(.444444)" clip-path="url(#squircle)"><use href="#art"/></g>'
          '<g transform="translate(144,478) scale(.296296)" clip-path="url(#squircle)"><use href="#art"/></g>'
          '<g transform="translate(208,482) scale(.222222)" clip-path="url(#squircle)"><use href="#art"/></g>'
          '<text x="320" y="445" font-size="15">THEMED ICON</text>'
          '<g transform="translate(320,464)"><circle cx="38" cy="38" r="38" fill="#26493E"/>'
          '<g transform="scale(.703704)"><use href="#mono"/></g></g>'
          '<text x="472" y="445" font-size="15">PALETTE</text>'
          '<rect x="472" y="470" width="64" height="48" rx="12" fill="#123342"/>'
          '<rect x="548" y="470" width="64" height="48" rx="12" fill="#75E2C4"/>'
          '<rect x="624" y="470" width="64" height="48" rx="12" fill="#B9F7E4"/>'
          '<text x="64" y="580" font-size="14">Adaptive foreground: 108 dp / essential artwork inside the 66 dp circular safe zone.</text></svg>')


if __name__ == "__main__":
    main()
