import { lessonDate, courseDates } from "../src/lib/study-calendar.mjs";
import course from "../src/lib/agent-lessons.json" with { type: "json" };
const lessons = new Map(
  course.lessons.map((l) => [l.key, lessonDate(l.week, l.day)]),
);
const projectName = "Agent 工程实战 · 55 天";
// The only Linear queries this service can perform. Never accept arbitrary GraphQL.
export const queries = {
  board: `query Board($team:String!, $label:ID!, $after:String) {
    viewer { id }
    team(id:$team) {
      id
      activeCycle { id number startsAt endsAt }
      states(first:100) { nodes { id type position } }
      issues(first:50,after:$after,filter:{labels:{some:{id:{eq:$label}}}}) {
        pageInfo { endCursor hasNextPage }
        nodes {
          id identifier title createdAt updatedAt dueDate assignee { id } state { type }
          cycle { id number isFuture } project { id name startDate targetDate }
        }
      }
    }
  }`,
  cycles: `query Schedule($team:String!) {
    team(id:$team) { id upcomingCycleCount cycles(first:50) { nodes { id startsAt endsAt } } }
  }`,
  projects: `query Projects($team:String!) {
    team(id:$team){ id projects(first:50){pageInfo{hasNextPage} nodes{id name}} }
  }`,
  projectDates: `mutation CourseDates($id:String!, $input:ProjectUpdateInput!){
    result:projectUpdate(id:$id,input:$input){success project{id startDate targetDate}}
  }`,
  projectCreate: `mutation CourseProject($input:ProjectCreateInput!){
    result:projectCreate(input:$input){success project{id}}
  }`,
  window: `mutation ExtendCourseWindow($id:String!){
    result:teamUpdate(id:$id,input:{upcomingCycleCount:12}){success team{id upcomingCycleCount}}
  }`,
  create: `mutation Create($input:IssueCreateInput!) {
    result:issueCreate(input:$input){success issue {identifier}}
  }`,
  update: `mutation Update($id:String!, $input:IssueUpdateInput!) {
    result:issueUpdate(id:$id,input:$input){success issue {identifier}}
  }`,
};
export class Invalid extends Error {}
export class Conflict extends Error {}

// Never forward upstream text, variables, or credentials to clients or logs.
export class LinearFailure extends Error {
  constructor(code, status = 0, line = 0) {
    super("Incomplete Linear response");
    this.code = code;
    this.status = status;
    this.line = Number.isInteger(line) ? line : 0;
  }
}

function failureCode(status, errors) {
  const message = errors?.[0]?.message || "";
  if (status === 429 || /rate limit/i.test(message)) return "LIMIT";
  if (
    status === 401 ||
    status === 403 ||
    /authentication|unauthorized|permission|scope/i.test(message)
  )
    return "PERMISSION";
  if (/complexity|too complex/i.test(message)) return "COMPLEXITY";
  if (/variable|expected type|unknown type/i.test(message)) return "VARIABLE";
  if (/cannot query field|unknown argument/i.test(message)) return "FIELD";
  if (status === 400 || errors?.length) return "QUERY";
  return "UPSTREAM";
}

export async function linear(env, operation, variables) {
  const key = ["board", "cycles", "projects"].includes(operation)
    ? env.LINEAR_READ_KEY
    : env.LINEAR_WRITE_KEY;
  if (!key || !env.LINEAR_TEAM_ID || !env.PUBLIC_LABEL_ID)
    throw new LinearFailure("SETTINGS");
  const response = await fetch("https://api.linear.app/graphql", {
    method: "POST",
    // This Workers compatibility date supports manual. Never forward a key to a redirect.
    redirect: "manual",
    signal: AbortSignal.timeout(10000),
    headers: { "Content-Type": "application/json", Authorization: key },
    body: JSON.stringify({ query: queries[operation], variables }),
  });
  if (response.status >= 300 && response.status < 400)
    throw new LinearFailure("REDIRECT", response.status);
  const { data, errors } = (await response.json().catch(() => null)) ?? {};
  if (!response.ok || !data || errors?.length) {
    throw new LinearFailure(
      failureCode(response.status, errors),
      response.status,
      errors?.[0]?.locations?.[0]?.line,
    );
  }
  return data;
}

export async function loadBoard(env, call = linear) {
  let after = null,
    team,
    viewer;
  const issues = [];
  do {
    ({ team, viewer } = await call(env, "board", {
      team: env.LINEAR_TEAM_ID,
      label: env.PUBLIC_LABEL_ID,
      after,
    }));
    if (!team || !team.id || team.id !== env.LINEAR_TEAM_ID)
      throw new LinearFailure("TEAM");
    const { nodes, pageInfo } = team.issues;
    issues.push(...nodes);
    if (!pageInfo.hasNextPage) break;
    if (
      !pageInfo.endCursor ||
      pageInfo.endCursor === after ||
      issues.length >= 1000
    )
      throw new LinearFailure("PAGINATION");
    after = pageInfo.endCursor;
  } while (after);
  return {
    issues,
    cycle: team.activeCycle,
    states: team.states.nodes,
    owner: viewer?.id,
  };
}

export function snapshot(board, { bot = false } = {}) {
  const c = board.cycle;
  return {
    syncedAt: new Date().toISOString(),
    cycle: c
      ? { number: c.number, startsAt: c.startsAt, endsAt: c.endsAt }
      : null,
    items: board.issues
      .filter((i) => !["canceled", "duplicate"].includes(i.state.type))
      .map((i) => ({
        key: i.identifier,
        title: i.title,
        createdAt: i.createdAt,
        updatedAt: i.updatedAt,
        dueDate: i.dueDate ?? null,
        ...(bot
          ? {
              assignment: !i.assignee
                ? "unassigned"
                : i.assignee.id === board.owner
                  ? "self"
                  : "other",
            }
          : {}),
        state: i.state.type,
        project: i.project?.name ?? null,
        cycle: i.cycle?.number ?? null,
        upcoming: i.cycle?.isFuture === true,
      })),
  };
}

export async function publish(env, call = linear) {
  return cacheSnapshot(env, snapshot(await loadBoard(env, call)));
}

export async function cacheSnapshot(env, data) {
  const json = JSON.stringify(data);
  // Keep one dated recovery point each day. Never publish archive keys via HTTP.
  const day = data.syncedAt.slice(0, 10);
  const backup = "backup:" + day;
  if (!(await env.SNAPSHOTS.get(backup)))
    await env.SNAPSHOTS.put(backup, json, { expirationTtl: 30 * 86400 });
  await env.SNAPSHOTS.put("current", json, { expirationTtl: 86400 });
}

const lanes = {
  backlog: "backlog",
  todo: "unstarted",
  scheduled: "unstarted",
  doing: "started",
  done: "completed",
  cancel: "canceled",
};
export async function change(env, body, bot, call = linear) {
  if (
    !body ||
    typeof body !== "object" ||
    Array.isArray(body) ||
    Object.keys(body).some(
      (k) =>
        ![
          "key",
          "title",
          "lane",
          "updatedAt",
          "dueDate",
          "assignToMe",
          "moveToCurrent",
          "align",
        ].includes(k),
    )
  )
    throw new Invalid();
  if (
    body.moveToCurrent !== undefined &&
    (body.moveToCurrent !== true ||
      !["todo", "doing", "done"].includes(body.lane))
  )
    throw new Invalid();
  if (
    body.align !== undefined &&
    (!bot ||
      !body.key ||
      !["project", "cycle", "window", "calendar", "dates"].includes(
        body.align,
      ) ||
      Object.keys(body).length !== 3)
  )
    throw new Invalid();
  if (body.assignToMe !== undefined && body.assignToMe !== true)
    throw new Invalid();
  if (body.dueDate !== undefined) {
    if (
      typeof body.dueDate !== "string" ||
      !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(body.dueDate)
    )
      throw new Invalid();
    const date = new Date(body.dueDate + "T00:00:00Z");
    if (
      !Number.isFinite(date.valueOf()) ||
      date.toISOString().slice(0, 10) !== body.dueDate
    )
      throw new Invalid();
  }
  const create = body.key === undefined;
  if (
    !create &&
    (typeof body.key !== "string" || typeof body.updatedAt !== "string")
  )
    throw new Invalid();
  if (body.lane !== undefined && !Object.hasOwn(lanes, body.lane))
    throw new Invalid();
  if (body.lane === "cancel" && (bot || create)) throw new Invalid();
  if (
    body.title !== undefined &&
    (typeof body.title !== "string" ||
      !body.title.trim() ||
      body.title.length > 200 ||
      /[\x00-\x1f]/.test(body.title))
  )
    throw new Invalid();
  if (
    (create && (!body.title || !body.lane || body.updatedAt !== undefined)) ||
    (!body.title &&
      !body.lane &&
      !body.dueDate &&
      !body.assignToMe &&
      !body.align)
  )
    throw new Invalid();
  const board = await loadBoard(env, call);
  const issue = board.issues.find((i) => i.identifier === body.key);
  if (
    !create &&
    (!issue ||
      ["canceled", "duplicate"].includes(issue.state.type) ||
      issue.updatedAt !== body.updatedAt)
  )
    throw new Conflict();
  const input = create
    ? { teamId: env.LINEAR_TEAM_ID, labelIds: [env.PUBLIC_LABEL_ID] }
    : {};
  if (body.align) {
    if (!eligible(board, issue, body.align === "calendar"))
      throw new Conflict();
    if (body.align === "window") {
      if (
        env.COURSE_SETUP !== "extend-12" ||
        issue.project?.name !== projectName
      )
        throw new Invalid();
      const { team } = await call(env, "cycles", { team: env.LINEAR_TEAM_ID });
      if (team?.id !== env.LINEAR_TEAM_ID || team.upcomingCycleCount !== 2)
        throw new Conflict();
      const { result } = await call(env, "window", { id: team.id });
      if (
        !result?.success ||
        result.team?.id !== team.id ||
        result.team.upcomingCycleCount !== 12
      )
        throw new Conflict();
      return issue.identifier;
    }
    if (body.align === "calendar" || body.align === "dates") {
      const project = issue.project;
      if (!project?.id || project.name !== projectName) throw new Conflict();
      if (body.align === "dates") {
        if (
          project.startDate === courseDates.startDate &&
          project.targetDate === courseDates.targetDate
        )
          return issue.identifier;
        if (
          project.startDate !== "2027-01-01" ||
          project.targetDate !== "2027-03-18"
        )
          throw new Conflict();
        const { result } = await call(env, "projectDates", {
          id: project.id,
          input: courseDates,
        });
        if (
          !result?.success ||
          result.project?.id !== project.id ||
          result.project.startDate !== courseDates.startDate ||
          result.project.targetDate !== courseDates.targetDate
        )
          throw new Conflict();
        return issue.identifier;
      }
      input.dueDate = lessons.get(issue.identifier);
      input.cycleId = await courseCycle(env, input.dueDate, call);
    } else if (body.align === "project") {
      if (issue.project) throw new Conflict();
      input.projectId = await courseProject(env, call);
    } else {
      if (issue.cycle) throw new Conflict();
      input.cycleId = await courseCycle(env, issue.dueDate, call);
    }
  }
  if (body.title) input.title = body.title.trim();
  if (body.dueDate) input.dueDate = body.dueDate;
  if (body.assignToMe) {
    // The only permitted assignee is the personal read key's Linear account.
    if (!board.owner || (issue?.assignee && issue.assignee.id !== board.owner))
      throw new Conflict();
    input.assigneeId = board.owner;
  }
  if (body.lane) {
    const state = board.states
      .filter((s) => s.type === lanes[body.lane])
      .sort((a, b) => a.position - b.position)[0];
    if (!state) throw new Invalid();
    input.stateId = state.id;
    if (body.lane === "scheduled") {
      if (
        create ||
        !issue.dueDate ||
        body.dueDate !== undefined ||
        !["backlog", "unstarted"].includes(issue.state.type)
      )
        throw new Invalid();
      const { team } = await call(env, "cycles", { team: env.LINEAR_TEAM_ID });
      if (team?.id !== env.LINEAR_TEAM_ID) throw new Conflict();
      // Use noon in the board's UTC+8 timezone. A later sprint may not exist yet.
      const day = Date.parse(issue.dueDate + "T12:00:00+08:00");
      if (!Number.isFinite(day)) throw new Invalid();
      input.cycleId =
        team.cycles.nodes.find(
          (c) => Date.parse(c.startsAt) <= day && day < Date.parse(c.endsAt),
        )?.id ?? null;
    } else if (body.lane === "backlog") input.cycleId = null;
    else if (body.lane !== "cancel" && (create || body.moveToCurrent)) {
      if (!board.cycle) throw new Invalid();
      input.cycleId = board.cycle.id;
    }
  }
  const { result } = await call(
    env,
    create ? "create" : "update",
    create ? { input } : { id: issue.id, input },
  );
  if (!result?.success || !result.issue?.identifier)
    throw new Error("Write failed");
  return result.issue.identifier;
}

function eligible(board, issue, migrate = false) {
  return (
    lessons.has(issue.identifier) &&
    !!board.owner &&
    issue.assignee?.id === board.owner &&
    ["started", "unstarted"].includes(issue.state.type) &&
    issue.dueDate >= (migrate ? "2027-01-01" : courseDates.startDate) &&
    issue.dueDate <= courseDates.targetDate
  );
}
async function courseProject(env, call) {
  const { team } = await call(env, "projects", { team: env.LINEAR_TEAM_ID });
  if (team?.id !== env.LINEAR_TEAM_ID || team.projects.pageInfo.hasNextPage)
    throw new Conflict();
  const found = team.projects.nodes.filter((p) => p.name === projectName);
  if (found.length > 1) throw new Conflict();
  if (found.length) return found[0].id;
  const { result } = await call(env, "projectCreate", {
    input: {
      teamIds: [team.id],
      name: projectName,
      ...courseDates,
    },
  });
  if (!result?.success || !result.project?.id) throw new Conflict();
  return result.project.id;
}
function matchDate(cycles, date) {
  const day = Date.parse(date + "T12:00:00+08:00");
  return cycles.find(
    (c) => Date.parse(c.startsAt) <= day && day < Date.parse(c.endsAt),
  );
}
async function courseCycle(env, date, call) {
  const { team } = await call(env, "cycles", { team: env.LINEAR_TEAM_ID });
  if (team?.id !== env.LINEAR_TEAM_ID) throw new Conflict();
  const cycles = team.cycles.nodes;
  const existing = matchDate(cycles, date);
  if (existing) return existing.id;
  // Linear provisions cycles asynchronously from the team window.
  throw new Conflict();
}
export async function reconcile(env, call = linear) {
  const board = await loadBoard(env, call);
  const pending = board.issues.filter((i) => eligible(board, i) && !i.cycle);
  if (!pending.length) return;
  const { team } = await call(env, "cycles", { team: env.LINEAR_TEAM_ID });
  if (team?.id !== env.LINEAR_TEAM_ID) throw new Conflict();
  let count = 0;
  for (const issue of pending) {
    const cycle = matchDate(team.cycles.nodes, issue.dueDate);
    if (!cycle) continue;
    const { result } = await call(env, "update", {
      id: issue.id,
      input: { cycleId: cycle.id },
    });
    if (!result?.success) throw new Conflict();
    if (++count === 5) break;
  }
}
