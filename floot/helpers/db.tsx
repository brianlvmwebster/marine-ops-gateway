import {type GeneratedAlways, Kysely, CamelCasePlugin} from 'kysely'
import {PostgresJSDialect} from 'kysely-postgres-js'
import {DB, kyselyIdentifierOverrides} from './schema'
import {companyDatabase} from '../platform/database'
import {databaseCompany} from '../platform/company-context'

// kysely's CamelCasePlugin can't recover a snake_case name that has an
// underscore directly before a digit (reminder_48h_sent -> reminder48hSent ->
// reminder48h_sent). The generated schema exports the exact spelling for such
// identifiers; everything else falls through to the default mapping.
class FlootCamelCasePlugin extends CamelCasePlugin {
  protected override snakeCase(str: string): string {
    return kyselyIdentifierOverrides[str] ?? super.snakeCase(str)
  }
}

const clients=new Map<string,Kysely<DB>>();
function currentDb(){const key=databaseCompany();let value=clients.get(key);if(!value){value=new Kysely<DB>({plugins:[new FlootCamelCasePlugin()],dialect:new PostgresJSDialect({postgres:companyDatabase()})});clients.set(key,value);}return value;}
export const db=new Proxy({} as Kysely<DB>,{get(_target,key){const value=(currentDb() as any)[key];return typeof value==='function'?value.bind(currentDb()):value;}});
