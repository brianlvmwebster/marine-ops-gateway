import { createHash } from 'node:crypto';
import { z } from 'zod';
import { customerJobContact } from '../helpers/customerJobContact';
import { emptyJob, jobModel } from '../helpers/jobModel';
import { defaultRepairOrderSort, repairLineStatuses, repairOrderPageSize, repairOrderSorts } from '../helpers/repairOrders';
import { serviceTime } from '../helpers/serviceTime';
import { unitJobVessel } from '../helpers/unitJobVessel';
import { jobStatuses } from '../helpers/workflowModel';
import { readBody } from './customers';
import { LAKEVIEW_ID, PlatformError, requireSameOrigin } from './policy';
import { platformStore } from './store';

const uuid = z.uuid();
const notes = z.string().max(10000);
const promised = z.string().regex(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/).nullable().optional();
const line = z.object({
  id: uuid,
  title: z.string().trim().min(1).max(250),
  notes: z.string().max(4000),
  status: z.enum(repairLineStatuses),
}).strict();
const lines = z.array(line).max(50).refine(items => new Set(items.map(item => item.id)).size === items.length);
const createInput = z.object({
  id: uuid, customerId: uuid, unitId: uuid, notes, promised, lines: lines.refine(items => items.length > 0),
}).strict();
const updateInput = z.object({ id: uuid, version: z.number().int().positive(), notes, lines, promised }).strict();
const lineStatusInput = z.object({ id: uuid, version: z.number().int().positive(), lineId: uuid,
  status: z.enum(repairLineStatuses) }).strict();
const listInput = z.object({
  q: z.string().trim().max(200),
  status: z.enum(['all', 'open', ...jobStatuses]),
  sort: z.enum(repairOrderSorts),
  page: z.coerce.number().int().min(0).max(100000),
  priority: z.enum(['all', 'Normal', 'High', 'Urgent']).default('all'),
  tiles: z.boolean().default(false),
});

export function repairOrdersStore(sql: any) {
  const platform = platformStore(sql);
  async function access(actor: number, company: string, creating = false) {
    if (company !== LAKEVIEW_ID) throw new PlatformError(403, 'Repair Orders is available for Lakeview only.');
    await platform.toolAccess(actor, company, 'service-desk');
    if (creating) await platform.toolAccess(actor, company, 'customers');
  }

  const fields = sql`j.id,j.version,j.created_at,j.updated_at,j.repair_order_promised_at as promised_at,
    coalesce(nullif(trim(j.data->>'ro'),''),'Job #' || j.job_number) as number,
    trim(concat_ws(' ',j.data->>'firstName',j.data->>'lastName')) as customer_name,
    trim(concat_ws(' ',nullif(j.data->>'year','0'),j.data->>'make',j.data->>'model')) as unit_description,
    coalesce(j.data->>'hullId','') as unit_serial,
    case j.data->>'status' when 'Completed' then 'Done' when 'Ready' then 'Done' when 'Scheduled' then 'New' when 'Onsite' then 'In Progress' when 'In progress' then 'In Progress' when 'Awaiting parts' then 'Awaiting Parts' when 'Cancelled' then 'Canceled' else j.data->>'status' end as status`;

  return {
    async list(actor: number, company: string, value: unknown) {
      const input = listInput.parse(value);
      await access(actor, company);
      const pattern = '%' + input.q.replace(/[\\%_]/g, '\\$&') + '%';
      const { priority, tiles } = input;
      const order = {
        promisedLatest: sql`promised_at desc nulls last,created_at desc nulls last,id desc`,
        promisedSoonest: sql`promised_at asc nulls last,created_at desc nulls last,id desc`,
        newest: sql`created_at desc nulls last,id desc`,
        oldest: sql`created_at asc nulls last,id asc`,
        updated: sql`updated_at desc nulls last,id desc`,
        customer: sql`lower(customer_name),created_at desc nulls last,id desc`,
      };
      const rows = await sql`with orders as (
        select ${fields},j.job_number,j.data->>'priority' as priority,j.data->>'appointment' as appointment,
          (j.data ? 'adminReview') as locked,
          j.data->>'pickup' as pickup,j.data->>'trailer' as trailer,j.data->>'technician' as technician
        from service_jobs j
      ), filtered as (
        select * from orders
        where (${input.status}='all' or status=${input.status}
          or (${input.status}='open' and status not in ('Done','Canceled') and appointment is distinct from 'Cancelled'))
          and (${priority}='all' or priority=${priority})
          and (concat_ws(' ',number,job_number,customer_name,unit_description,unit_serial,technician) ilike ${pattern}
            or (${tiles} and exists(select 1 from repair_order_lines l where l.order_id=orders.id and l.title ilike ${pattern})))
      ), paged as (
        select * from filtered order by ${order[input.sort]}
        limit ${repairOrderPageSize} offset ${input.page * repairOrderPageSize}
      )
      select (select count(*)::integer from filtered) as total, coalesce((
        select jsonb_agg(to_jsonb(paged) || jsonb_build_object('line_count',l.line_count)
          || case when ${tiles} then jsonb_build_object('checklist',l.checklist) else '{}'::jsonb end
          order by ${order[input.sort]})
        from paged cross join lateral (
          select count(*)::int as line_count,
            case when ${tiles} then coalesce(jsonb_agg(jsonb_build_object('id',id,'title',title,'status',status)
              order by position),'[]'::jsonb) end as checklist
          from repair_order_lines where order_id=paged.id
        ) l
      ),'[]'::jsonb) as rows`;
      return rows[0];
    },

    async detail(actor: number, company: string, id: string) {
      await access(actor, company);
      const [order] = await sql`select ${fields},c.customer_id,u.unit_id,coalesce(j.data->>'notes','') as notes,
        (j.data ? 'adminReview') as locked,
        coalesce((
          select jsonb_agg(jsonb_build_object('id',l.id,'title',l.title,'notes',l.notes,'status',l.status) order by l.position)
          from repair_order_lines l where l.order_id=j.id
        ),'[]'::jsonb) as lines
        from service_jobs j
        left join customer_service_jobs c on c.job_id=j.id and c.company_id=${company}
        left join customer_unit_service_jobs u on u.job_id=j.id and u.company_id=${company}
        where j.id=${id}`;
      if (!order) throw new PlatformError(404, 'Repair order not found.');
      return { ...order, line_count: order.lines.length };
    },

    async create(actor: number, company: string, value: unknown) {
      const input = createInput.parse(value);
      await access(actor, company, true);
      const promisedAt = parsePromisedTime(input.promised);
      const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex');
      return sql.begin(async (tx: any) => {
        await tx`select pg_advisory_xact_lock(hashtextextended(${input.id},0))`;
        const [previous] = await tx`select submission_hash from repair_order_intakes where order_id=${input.id}`;
        if (previous) {
          if (previous.submission_hash !== hash) throw new PlatformError(409, 'This submission was already saved. Reopen the order from the list.');
          return { id: input.id };
        }
        const [customer] = await tx`select * from customers where company_id=${company} and id=${input.customerId} for share`;
        if (!customer || customer.status !== 'active') throw new PlatformError(409, 'Choose an available customer.');
        const [unit] = await tx`select * from customer_units where company_id=${company} and id=${input.unitId} for share`;
        if (!unit || unit.status !== 'active' || unit.customer_id !== customer.id)
          throw new PlatformError(409, 'Choose an available unit assigned to the selected customer.');

        const contact = customerJobContact(customer);
        const vessel = unitJobVessel(unit);
        const data = jobModel.parse({
          ...emptyJob, ...contact, ...vessel, repairOrderIntake: true,
          firstName: contact.firstName.slice(0, 200), lastName: contact.lastName.slice(0, 200),
          phone: contact.phone.slice(0, 200), email: contact.email.slice(0, 300),
          year: vessel.year.slice(0, 100), make: vessel.make.slice(0, 300),
          model: (vessel.model || unit.name || unit.length).slice(0, 300),
          notes: input.notes, scheduleMode: 'day', time: '', duration: 0,
        });
        const [order] = await tx`insert into service_jobs(id,data,calendar_eligible,repair_order_promised_at) values
          (${input.id},${tx.json(data)},false,${promisedAt}) on conflict(id) do nothing returning job_number`;
        if (!order) throw new PlatformError(409, 'That submission is already in use.');
        await tx`update service_jobs set data=jsonb_set(data,'{ro}',to_jsonb(${'RO-'+order.job_number}::text)) where id=${input.id}`;
        await tx`insert into repair_order_intakes(order_id,submission_hash) values(${input.id},${hash})`;
        await tx`insert into customer_service_jobs(company_id,customer_id,job_id) values(${company},${customer.id},${input.id})`;
        await tx`insert into customer_unit_service_jobs(company_id,unit_id,job_id) values(${company},${unit.id},${input.id})`;
        await saveLines(tx, input.id, input.lines, []);
        await tx`insert into platform_audit(actor_user_id,company_id,action,detail) values
          (${actor},${company},'repair_order.created',${tx.json({ id: input.id, lineCount: input.lines.length })})`;
        return { id: input.id };
      });
    },

    async updateLineStatus(actor: number, company: string, value: unknown) {
      const input = lineStatusInput.parse(value);
      await access(actor, company);
      return sql.begin(async (tx: any) => {
        const [order] = await tx`select version,data from service_jobs where id=${input.id} for update`;
        if (!order) throw new PlatformError(404, 'Repair order not found.');
        if (order.version !== input.version) throw new PlatformError(409, 'This repair order changed. Refresh before updating its jobs.');
        if (order.data.adminReview) throw new PlatformError(409, 'This order is locked after Service Admin review.');
        const changed = await tx`update repair_order_lines set status=${input.status}
          where id=${input.lineId} and order_id=${input.id} returning id`;
        if (!changed.length) throw new PlatformError(404, 'Job line not found on this repair order.');
        const [saved] = await tx`update service_jobs set version=version+1,updated_at=now()
          where id=${input.id} returning version`;
        await tx`insert into platform_audit(actor_user_id,company_id,action,detail) values
          (${actor},${company},'repair_order.line_status_updated',${tx.json({id:input.id,lineId:input.lineId,status:input.status})})`;
        return { version: saved.version, status: input.status };
      });
    },

    async update(actor: number, company: string, value: unknown) {
      const input = updateInput.parse(value);
      await access(actor, company);
      const promisedAt = parsePromisedTime(input.promised);
      return sql.begin(async (tx: any) => {
        const [order] = await tx`select id,version,data from service_jobs where id=${input.id} for update`;
        if (!order) throw new PlatformError(404, 'Repair order not found.');
        if (order.version !== input.version) throw new PlatformError(409, 'This repair order changed. Reopen it before saving.');
        if (order.data.adminReview)
          throw new PlatformError(409, 'This completed order is locked after Service Admin review.');
        const previous = await tx`select id from repair_order_lines where order_id=${input.id} order by position`;
        if (previous.some((item: { id: string }, i: number) => input.lines[i]?.id !== item.id))
          throw new PlatformError(400, 'Existing job lines must stay on the order. Use Canceled for work that will not proceed.');
        await saveLines(tx, input.id, input.lines, previous);
        await tx`update service_jobs set data=jsonb_set(data,'{notes}',to_jsonb(${input.notes}::text)),
          repair_order_promised_at=case when ${input.promised !== undefined} then ${promisedAt}::timestamptz else repair_order_promised_at end,
          version=version+1,updated_at=now() where id=${input.id}`;
        await tx`insert into platform_audit(actor_user_id,company_id,action,detail) values
          (${actor},${company},'repair_order.updated',${tx.json({ id: input.id, lineCount: input.lines.length })})`;
        return { id: input.id };
      });
    },
  };
}

function parsePromisedTime(value: string | null | undefined) {
  if (!value) return null;
  const [date, time] = value.split('T');
  try {
    return serviceTime.toUtc(date, time);
  } catch {
    throw new PlatformError(400, 'Enter a valid promised date and time in Eastern Time.');
  }
}

async function saveLines(tx: any, orderId: string, items: z.infer<typeof lines>, previous: { id: string }[]) {
  for (const [index, item] of items.entries()) {
    if (index < previous.length) {
      await tx`update repair_order_lines set title=${item.title},notes=${item.notes},status=${item.status}
        where id=${item.id} and order_id=${orderId}`;
    } else {
      const inserted = await tx`insert into repair_order_lines(id,order_id,position,title,notes,status) values
        (${item.id},${orderId},${index + 1},${item.title},${item.notes},${item.status}) on conflict(id) do nothing returning id`;
      if (!inserted.length) throw new PlatformError(409, 'This job line already belongs to a repair order.');
    }
  }
}

export function repairOrdersHandler(store: ReturnType<typeof repairOrdersStore>, authenticate: (request: Request) => Promise<number>) {
  return async (request: Request) => {
    try {
      let actor: number;
      try { actor = await authenticate(request); } catch { throw new PlatformError(401, 'Sign in to continue.'); }
      if (!Number.isSafeInteger(actor) || actor <= 0) throw new PlatformError(401, 'Sign in to continue.');
      const { pathname, searchParams } = new URL(request.url);
      const company = uuid.parse(searchParams.get('companyId'));
      if (request.method === 'GET' && pathname === '/_api/repair-orders') {
        const id = searchParams.get('id');
        if (id) return Response.json(await store.detail(actor, company, uuid.parse(id)));
        return Response.json(await store.list(actor, company, {
          q: searchParams.get('q') ?? '', status: searchParams.get('status') ?? 'all',
          sort: searchParams.get('sort') ?? defaultRepairOrderSort, page: searchParams.get('page') ?? '0',
          priority: searchParams.get('priority') ?? 'all', tiles: searchParams.get('view') === 'tiles',
        }));
      }
      if (request.method === 'POST' && pathname === '/_api/repair-orders/line-status') {
        requireSameOrigin(request);
        return Response.json(await store.updateLineStatus(actor, company, await readBody(request)));
      }
      if (request.method === 'POST' && ['/_api/repair-orders/create', '/_api/repair-orders/update'].includes(pathname)) {
        requireSameOrigin(request);
        const body = await readBody(request);
        return Response.json(pathname.endsWith('/create')
          ? await store.create(actor, company, body) : await store.update(actor, company, body));
      }
      return Response.json({ error: 'Not found.' }, { status: 404 });
    } catch (error) {
      if (error instanceof PlatformError) return Response.json({ error: error.message }, { status: error.status });
      if (error instanceof z.ZodError) return Response.json({ error: 'Check the repair order fields. New orders need a customer, a unit, and at least one job.' }, { status: 400 });
      console.error('Repair order operation failed');
      return Response.json({ error: 'Repair Orders is temporarily unavailable.' }, { status: 503 });
    }
  };
}
