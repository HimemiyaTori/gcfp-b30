import { DatabaseSync } from 'node:sqlite'
import { getMigrations } from 'better-auth/db/migration'
import { createAuth } from '../worker/auth.ts'

// 认证表由实际安装的 Better Auth 与插件配置生成，仅输出供对照
const database = new DatabaseSync(':memory:')
try {
    const auth = createAuth({ DB: database, BETTER_AUTH_API_KEY: 'schema-generation-only-not-a-deployment-secret' }, 'https://localhost')
    const migration = await getMigrations({ ...auth.options, database })
    const sql = await migration.compileMigrations()
    console.log(sql)
} finally {
    database.close()
}
