// Runs before any test module is imported, so ConfigModule (evaluated at import
// time) sees the service identity it would normally receive from the container.
process.env.SERVICE_NAME = 'api-gateway';
