"""Adds classes.dex to an APK produced by aapt2, keeping other entries intact."""
import sys
import zipfile


def main():
    if len(sys.argv) != 4:
        print("usage: add_dex.py in.apk classes.dex out.apk", file=sys.stderr)
        return 2
    apk_path, dex_path, out_path = sys.argv[1], sys.argv[2], sys.argv[3]
    with zipfile.ZipFile(apk_path, "r") as zin:
        with zipfile.ZipFile(out_path, "w") as zout:
            for item in zin.infolist():
                data = zin.read(item.filename)
                zout.writestr(item, data)
            zout.write(dex_path, "classes.dex", compress_type=zipfile.ZIP_DEFLATED)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
