const baseUrl = process.env.LOAD_TEST_URL || 'http://127.0.0.1:4000';
const duration = Number(process.env.LOAD_TEST_DURATION || 10);
const connections = Number(process.env.LOAD_TEST_CONNECTIONS || 10);

const cases = [
  { name: 'health', path: '/dexbotx/health' },
  { name: 'public-presets', path: '/templates/presets' },
];

async function run() {
  const autocannon = (await import('autocannon')).default;
  for (const item of cases) {
    const result = await autocannon({
      url: `${baseUrl}${item.path}`,
      connections,
      duration,
      pipelining: 1,
      headers: {
        'accept': 'application/json',
      },
    });
    console.log(`${item.name}: ${result.requests.average.toFixed(1)} req/s, ${result.errors} errors, ${result.timeouts} timeouts`);
  }
}

run().catch((error) => {
  console.error(error);
  process.exit(1);
});
