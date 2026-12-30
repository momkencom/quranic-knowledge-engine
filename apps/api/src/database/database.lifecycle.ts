import { Inject, Injectable, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { QkeDatabase, SqliteDatabase } from '@qke/database';
import { ensureSqliteThemesSchema } from '../themes/themes.sqlite-schema.js';
import { DATABASE } from './database.token.js';

@Injectable()
export class DatabaseLifecycle implements OnApplicationShutdown, OnModuleInit {
  constructor(@Inject(DATABASE) private readonly database: QkeDatabase) {}
  async onModuleInit(): Promise<void> {
    if (this.database.driver === 'sqlite') await ensureSqliteThemesSchema(this.database as SqliteDatabase);
  }
  async onApplicationShutdown(): Promise<void> { await this.database.close(); }
}
