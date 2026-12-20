import 'dotenv/config';
import { DataSource } from 'typeorm';
import { validateDatabaseEnvironment } from '../config/validate-database-environment';
/**
 * Standalone TypeORM configuration for migration commands.
 *
 * The NestJS application configures TypeORM through AppModule.
 * The CLI cannot rely on NestJS bootstrapping, so it needs its own
 * DataSource instance.
 *
 * Load environment configuration and enforce the shared database
 * safety policy before constructing the standalone DataSource.
 *
 * Keep synchronize disabled. Database structure changes must be
 * introduced through reviewed, version-controlled migrations.
 */
const dataSource = new DataSource({
  type: 'postgres',
  url: validateDatabaseEnvironment(process.env),
  synchronize: false,
  migrationsRun: false,
  migrationsTableName: 'typeorm_migrations',
  migrations: ['src/database/migrations/*.ts'],
});
export default dataSource;
