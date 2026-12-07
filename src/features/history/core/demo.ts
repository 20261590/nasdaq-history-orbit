const MOCK_HOSTNAMES = [
  'www.naver.com', 'www.daum.net', 'www.kaist.ac.kr', 'www.samsung.com',
  'github.com', 'developer.mozilla.org', 'www.bbc.co.uk', 'www.wikipedia.org',
  'www.spiegel.de', 'www.yahoo.co.jp', 'www.gov.sg', 'www.iisc.ac.in',
  'unmapped-history.dev', 'testsafebrowsing.appspot.com',
] as const

// Google's official Safe Browsing test pages: harmless, but listed as threats so the
// Google risk check has something to find in the demo.
const SAFE_BROWSING_TEST_PAGES = ['/s/malware.html', '/s/phishing.html', '/s/unwanted.html'] as const

// Demo-only URLs carrying fake credentials and contact details so the local privacy review
// has findings to show. Every value is made up. Keyed by visit index; each keeps that
// index's hostname so site counts stay the same.
const PRIVACY_DEMO_PATHS: Readonly<Record<number, string>> = {
  2: '/apply/verify?phone=010-0000-1234',
  3: '/sec/support/ask?email=demo.student%40example.com',
  4: '/login/oauth/callback?access_token=DEMOgho9Xk2LmQ7rT4vB8nZ1&state=demo',
  5: '/ko/docs/Web/API#id_token=eyJhbGciOiJIUzI1.eyJzdWIiOiJkZW1v.c2lnbmF0dXJlZGVtbw',
  9: '/account?sessionid=DEMOsess7Kd2Pq9Lx4',
  10: '/explainers?ref=7f3a9c2e5b8d1f4a6c0e2b9d',
  15: '/member/login?password=demoPass2026',
  18: '/settings/tokens?api_key=DEMOkey4Nb7Vc1Xz8Qw3',
}

function demoPath(index: number, hostname: string): string {
  if (hostname === 'testsafebrowsing.appspot.com') {
    return SAFE_BROWSING_TEST_PAGES[Math.floor(index / MOCK_HOSTNAMES.length) % SAFE_BROWSING_TEST_PAGES.length] ?? '/'
  }
  return PRIVACY_DEMO_PATHS[index] ?? `/reading/${index % 23}`
}

export function createDemoHistory(): unknown {
  return {
    history: Array.from({ length: 420 }, (_, index) => {
      const hostname = MOCK_HOSTNAMES[index % MOCK_HOSTNAMES.length] ?? MOCK_HOSTNAMES[0]
      return {
        id: `mock-${index}`,
        url: `https://${hostname}${demoPath(index, hostname)}`,
        title: `MOCK reading ${index + 1}`,
        timestamp: Date.UTC(2025, 2, 3) + index * 3_600_000,
      }
    }),
  }
}
