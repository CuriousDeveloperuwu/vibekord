#!/usr/bin/env python3
"""Check the 0085 copy contract without requiring an installed JS workspace."""

import argparse
import json
from pathlib import Path
import re
import sys

LOCALES = ('en', 'cs', 'es', 'fr', 'it', 'ru', 'zh', 'pt-BR', 'tr')
OBS_KEYS = tuple('obsShare.' + key for key in (
    'title', 'active', 'serverUrl', 'token', 'tokenExpiry', 'tokenExpired',
    'copy', 'copyUrl', 'copyToken', 'copyFailed', 'instructions', 'prepare',
    'regenerate', 'stop', 'cancel', 'createFailed', 'stopFailed', 'working',
))
STREAM_KEYS = (
    'hidePausedStreams', 'hiddenPausedStreams_one', 'hiddenPausedStreams_other',
    'enterGridFullscreen', 'exitGridFullscreen', 'allPausedStreamsHidden',
    'noVisibleVoiceTiles', 'watchStream', 'newStreamHidesIn', 'copied',
)
ENCODER_KEYS = tuple('settings.' + key for key in (
    'nativeEncoderBackend', 'windowsNativeEncoderDescription',
    'nativeEncoderDescription', 'encoderAuto', 'encoderUsable',
    'encoderUnavailable', 'encoderFailed', 'encoderNotTested', 'encoderSaveFailed',
    'encoderChecking', 'encoderCheck', 'encoderBusy', 'encoderProbeUnavailable',
    'encoderProbeFailed', 'encoderProbeReady', 'encoderActiveAtCheck',
    'encoderTestProfile',
))
AUDIO_KEYS = tuple('sourcePicker.' + key for key in (
    'audioTitle', 'audioDescription', 'audioSources', 'systemAudio', 'noAudio',
))
DESKTOP_GAPS = ('menu.openLogsFolder',) + tuple('settings.' + key for key in (
    'spellcheck', 'spellcheckDescription', 'screenShare',
    'captureAllAudioOutputs', 'captureAllAudioOutputsDescription',
    'logsFolder', 'logsFolderDescription', 'openLogsFolder',
))
# Validate the interpolation names, not the translated text or word order.
PLACEHOLDER = re.compile(r'\{\{\s*-?\s*([^},\s]+)[^}]*\}\}')


def unique_object(items):
    result = {}
    for key, value in items:
        if key in result:
            raise ValueError(f'duplicate JSON key: {key}')
        result[key] = value
    return result


def read_json(path):
    with path.open(encoding='utf-8') as file:
        return json.load(file, object_pairs_hook=unique_object)


def lookup(value, key):
    for segment in key.split('.'):
        if not isinstance(value, dict):
            return None
        value = value.get(segment)
    return value


def compare_keys(english, translated, keys):
    errors = []
    for key in keys:
        original = lookup(english, key)
        value = lookup(translated, key)
        if not isinstance(original, str) or not original.strip():
            errors.append(f'English reference missing: {key}')
        elif not isinstance(value, str) or not value.strip():
            errors.append(f'missing/empty: {key}')
        elif sorted(PLACEHOLDER.findall(original)) != sorted(PLACEHOLDER.findall(value)):
            errors.append(f'interpolation mismatch: {key}')
    return errors


def audit(root):
    errors = []
    for app, keys in (
        ('client', OBS_KEYS + STREAM_KEYS),
        ('desktop', ENCODER_KEYS + AUDIO_KEYS + DESKTOP_GAPS),
    ):
        directory = root / 'apps' / app / 'src' / 'i18n' / 'locales'
        english = read_json(directory / 'en' / 'common.json')
        for locale in LOCALES:
            translated = read_json(directory / locale / 'common.json')
            issues = compare_keys(english, translated, keys)
            if app == 'client' and locale in ('cs', 'ru'):
                for category in ('few', 'many'):
                    key = f'hiddenPausedStreams_{category}'
                    value = lookup(translated, key)
                    if not isinstance(value, str) or PLACEHOLDER.findall(value) != ['count']:
                        issues.append(f'missing/invalid plural: {key}')
            errors.extend(f'{app}/{locale}: {issue}' for issue in issues)
    return errors


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--root', type=Path, default=Path(__file__).resolve().parents[3])
    args = parser.parse_args()
    try:
        errors = audit(args.root)
    except (OSError, ValueError) as error:
        parser.error(str(error))
    if errors:
        print('\n'.join(errors), file=sys.stderr)
        return 1
    print('0085 copy contract: all nine locales passed for client and desktop.')
    return 0


if __name__ == '__main__':
    sys.exit(main())
