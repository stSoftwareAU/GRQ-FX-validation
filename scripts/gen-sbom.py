#!/usr/bin/env python3
"""Generate the CycloneDX SBOM using Python's standard library."""

import sys

from gen_sbom import main


if __name__ == "__main__":
    try:
        main()
    except (OSError, ValueError) as error:
        print(f"[gen-sbom] FAIL: {error}", file=sys.stderr)
        sys.exit(1)
