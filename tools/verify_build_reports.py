"""Summarize completed Android test/lint reports without reading signing inputs."""
from pathlib import Path
import json
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]


def main():
    result = {}
    for variant in ('Debug', 'Release'):
        directory = ROOT / ('app/build/test-results/test' + variant + 'UnitTest')
        files = sorted(directory.glob('TEST-*.xml'))
        assert files, 'Missing test reports: ' + variant
        totals = dict.fromkeys(('tests', 'failures', 'errors', 'skipped'), 0)
        suites = {}
        for file in files:
            suite = ET.parse(file).getroot()
            suites[suite.attrib['name']] = int(suite.attrib['tests'])
            for key in totals:
                totals[key] += int(suite.attrib.get(key, 0))
        assert totals['tests'] > 0 and not any(totals[k] for k in ('failures', 'errors', 'skipped'))
        lint = ET.parse(ROOT / ('app/build/reports/lint-results-' + variant.lower() + '.xml')).getroot()
        issues = {}
        for issue in lint.findall('issue'):
            key = issue.attrib['severity'] + ':' + issue.attrib['id']
            issues[key] = issues.get(key, 0) + 1
            assert issue.attrib['severity'] not in ('Error', 'Fatal'), 'Lint error: ' + key
        result[variant.lower()] = {'totals': totals, 'suites': suites, 'lint': issues}
    print(json.dumps(result, indent=2))


if __name__ == '__main__':
    main()
