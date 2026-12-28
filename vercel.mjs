function origin(variable) {
  const value = new URL(process.env[variable] ?? '');
  if (value.protocol !== 'https:' || value.pathname !== '/' || value.username ||
      value.password || value.search || value.hash) {
    throw new Error(`${variable} must be an HTTPS service origin without credentials or a path`);
  }
  return value.origin;
}

const auth = origin('OPSHUB_AUTH_URL');
const tasks = origin('OPSHUB_TASKS_URL');
const analytics = origin('OPSHUB_ANALYTICS_URL');
export const config = {
  framework: null,
  buildCommand: 'npm run build',
  outputDirectory: 'dist/web',
  redirects: [{ source: '/', destination: '/app/', permanent: false }],
  rewrites: [
    { source: '/api/auth/:path*', destination: auth + '/api/auth/:path*' },
    { source: '/api/work/:path*', destination: tasks + '/api/work/:path*' },
    { source: '/api/analytics/:path*', destination: analytics + '/api/analytics/:path*' },
    ...['app', 'admin', 'widget'].map(surface => ({
      source: `/${surface}`, destination: `/${surface}/index.html`,
    })),
  ],
  headers: [
    { source: '/:path*', headers: [
      { key: 'X-Content-Type-Options', value: 'nosniff' },
      { key: 'Referrer-Policy', value: 'strict-origin-when-cross-origin' },
    ] },
    ...['app', 'admin'].map(surface => ({ source: `/${surface}/:path*`, headers: [
      { key: 'X-Frame-Options', value: 'DENY' },
    ] })),
  ],
};
