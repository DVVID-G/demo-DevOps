import { join } from 'path';
import type { PGliteOptions } from '@electric-sql/pglite';
import { TypeOrmModuleOptions } from '@nestjs/typeorm';
import { ConfigService } from '@nestjs/config';
import { PGliteDriver } from 'typeorm-pglite';

/**
 * Builds TypeORM options from DATABASE_URL when set (e.g. Render "Connect database"),
 * otherwise from DB_HOST, DB_PORT, DB_USERNAME, DB_PASSWORD, DB_NAME.
 */
function getConnectionFromEnv(): {
  host: string;
  port: number;
  username: string;
  password: string;
  database: string;
  ssl?: boolean | { rejectUnauthorized: boolean };
} {
  const databaseUrl = process.env.DATABASE_URL;
  if (databaseUrl) {
    const url = new URL(databaseUrl);
    const database = url.pathname.replace(/^\//, '') || 'travelsplit';
    const ssl =
      url.searchParams.get('sslmode') === 'require' ||
      databaseUrl.includes('sslmode=require')
        ? { rejectUnauthorized: false }
        : undefined;
    return {
      host: url.hostname,
      port: parseInt(url.port || '5432', 10),
      username: decodeURIComponent(url.username),
      password: decodeURIComponent(url.password),
      database,
      ...(ssl && { ssl }),
    };
  }
  return {
    host: process.env.DB_HOST || 'localhost',
    port: parseInt(process.env.DB_PORT || '5432', 10),
    username: process.env.DB_USERNAME || 'postgres',
    password: process.env.DB_PASSWORD || 'postgres',
    database: process.env.DB_NAME || 'travelsplit',
  };
}

/**
 * Resolves PGlite on-disk data directory (embedded Postgres, no Docker).
 *
 * @param configService - Nest ConfigService
 * @returns Absolute path for PGlite `dataDir`
 */
function getPgliteDataDir(configService: ConfigService): string {
  const fromEnv = configService.get<string>('PGLITE_DATA_DIR');
  if (fromEnv && fromEnv.trim() !== '') {
    return fromEnv.trim();
  }
  return join(process.cwd(), '.pglite-data');
}

/**
 * Whether to run pending migrations on application startup (useful for embedded PGlite).
 *
 * @param configService - Nest ConfigService
 * @param defaultValue - Default when env is unset
 */
function getMigrationsRun(
  configService: ConfigService,
  defaultValue: boolean,
): boolean {
  const raw = configService.get<string>('DB_MIGRATIONS_RUN');
  if (raw === undefined || raw === '') {
    return defaultValue;
  }
  return raw === 'true' || raw === '1';
}

/**
 * PostgreSQL via TypeORM: TCP `pg` driver, or embedded PGlite when `DB_USE_PGLITE=true`.
 * Uses DATABASE_URL or variables DB_* for TCP connections.
 */
export const getDatabaseConfig = (
  configService: ConfigService,
): TypeOrmModuleOptions => {
  const base: Pick<
    TypeOrmModuleOptions,
    'entities' | 'migrations' | 'synchronize' | 'logging' | 'migrationsTableName'
  > = {
    entities: [__dirname + '/../**/*.entity{.ts,.js}'],
    migrations: [__dirname + '/../migrations/**/*{.ts,.js}'],
    synchronize: configService.get<boolean>('DB_SYNCHRONIZE', false),
    logging: configService.get<boolean>('DB_LOGGING', false),
    migrationsTableName: 'migrations',
  };

  const usePglite = configService.get<string>('DB_USE_PGLITE') === 'true';
  if (usePglite) {
    const pgliteOptions: PGliteOptions = {
      dataDir: getPgliteDataDir(configService),
    };
    return {
      type: 'postgres',
      driver: new PGliteDriver(pgliteOptions).driver,
      installExtensions: false,
      ...base,
      migrationsRun: getMigrationsRun(configService, true),
    };
  }

  const conn = getConnectionFromEnv();
  return {
    type: 'postgres',
    host: conn.host,
    port: conn.port,
    username: conn.username,
    password: conn.password,
    database: conn.database,
    ...(conn.ssl && { ssl: conn.ssl }),
    ...base,
    migrationsRun: getMigrationsRun(configService, false),
  };
};
