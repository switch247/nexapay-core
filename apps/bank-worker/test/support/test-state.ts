import type { INestApplication } from '@nestjs/common';
import { getConnectionToken } from '@nestjs/mongoose';
import type { Connection } from 'mongoose';

/** Deletes documents so unique indexes survive between tests. */
export async function resetWorkerState(app: INestApplication): Promise<void> {
  const connection = app.get<Connection>(getConnectionToken());

  if (connection.db === undefined) {
    throw new Error('Mongo connection is not ready');
  }

  const collections = await connection.db.collections();

  await Promise.all(
    collections.map(async (collection) => {
      await collection.deleteMany({});
    }),
  );
}
