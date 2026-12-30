"""Shared local toolchain paths (unified under C:/android-tools; override ANDROID_TOOLS_HOME)."""
import os
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
ANDROID_TOOLS = Path(os.environ.get('ANDROID_TOOLS_HOME', 'C:/android-tools'))
JAVA_HOME = ANDROID_TOOLS / 'jdk-17.0.9-lite'
ANDROID_HOME = ANDROID_TOOLS / 'android-sdk'
GRADLE_HOME = ANDROID_TOOLS / 'gradle-home'
GRADLE_LIB = ANDROID_TOOLS / 'gradle-8.9/lib'
BUILD_TOOLS = ANDROID_HOME / 'build-tools/35.0.0'
SIGNING_PRIVATE = ROOT / 'signing/private'
SIGNING_BACKUP = ROOT / 'signing/backup'
