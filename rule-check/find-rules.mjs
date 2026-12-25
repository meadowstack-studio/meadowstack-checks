/*
 * Finds the permission rules in JavaScript and TypeScript files and says how to take each one out.
 *
 * A rule is known by its form and its words, never by its meaning, so read the list (--list) before the tests run.
 *
 *   refusal     if (!can(user, "order.approve")) throw …      the condition becomes false, so it never refuses
 *   guard       requireAdmin(user);                           the call goes
 *   middleware  router.delete("/:id", requireAdmin, remove)   the argument goes
 *   condition   order.status === "draft" && isMine            one part of an "and" becomes true
 *   answer      return user.role === "admin";                 true, in a function that answers "may they?"
 *   filter      where: { id, companyId }                      the owner or the company goes from the query
 *   table       member: ["order.read"]                        a role gets one action it does not have
 *
 * Every replacement leaves a file that parses, so a failing test has noticed the rule and not a typing mistake.
 */

const set = (words) => new Set(words.split(" "));

// Words that make a name a question about permission: isOwner, hasAccess, is_logged_in.
const PERMISSION = set(
  "admin admins administrator owner owns owned member allowed authorized authorised authenticated permitted permission permissions role roles access rights manager staff superuser signed logged mine scope scopes moderator editor approver reviewer entitled eligible",
);
// Words that make a call a guard after a verb such as "require": requireUser, assertSameTeam, throwIfNotAllowed.
const GUARDED = new Set([
  ...PERMISSION,
  ...set(
    "auth authentication authorization authorisation user session login can policy policies tenant company team org organization organisation workspace account same own",
  ),
]);
const GUARD_VERBS = set("check assert require requires ensure enforce verify guard throw deny restrict protect only");
const GUARDS_ALONE = set("authorize authorise authenticate");
// A name with one of these does more than refuse (checkAndRemoveUser), or asks about a thing (isAllowedFileType).
const DOES_MORE = set("and add create delete fetch get load remove save send set update");
const THINGS = set("extension file files format image mime size type types");
// Names of a field that says whose a record is: ownerId, createdBy, company_id.
const OWNERSHIP = set(
  "owner user author creator created requester requested assignee assigned decided customer client company org organization organisation team tenant workspace account member employee",
);
// Names of the person who is signed in: user.id, session.userId, ctx.actor.id.
const PERSON = set("user actor me viewer session person principal current logged signed in ctx context auth");
// Names of what holds permissions: user.roles, rolePermissions[role], session.scopes.
const HOLDERS = set(
  "role roles permission permissions scope scopes grant grants ability abilities rights capabilities",
);
const TABLES = set("role roles permission permissions grant grants ability abilities access rights");
const RULE_BOOKS = new Set([...TABLES, "policy", "policies", "rules"]);
// Reading or changing many records at once: without a filter the call still runs, on the records of everybody.
const MANY = set("findMany findFirst findFirstOrThrow count updateMany deleteMany aggregate groupBy");
const MONGO = set(
  "find findOne findOneAndUpdate findOneAndDelete findOneAndReplace updateOne updateMany deleteOne deleteMany countDocuments exists",
);
// Methods of arrays and collections: orders.find() is not the app's own find(user, id).
const COLLECTION = set("find filter some every has get includes map forEach reduce sort at");
const HTTP = set("get post put patch delete del all use route options head");

// What a refusal says when it is about permission: 401, 403, "Forbidden", "You must be signed in".
const REFUSAL_WORDS =
  /\b40[13]\b|forbidden|unauthori[sz]ed|unauthenticated|access[ _-]?denied|permission|not[ _-]?(allowed|permitted|authori[sz]ed|authenticated|signed[ _-]?in|logged[ _-]?in|a member|part of)|must be (signed|logged) in|login required/i;
const TO_LOGIN = /redirect\w*\([^)]*(log|sign)[_-]?in/i;
const LEAVING_CALL = set("redirect permanentRedirect notFound forbidden unauthorized");

/** Is it the name of a field that says whose a record is? One id only: teamId_userId is a key, not an owner. */
const ownerField = (name) => {
  const words = wordsOf(name);
  return (
    words.length > 1 &&
    OWNERSHIP.has(words[0]) &&
    ["id", "by", "slug", "key", "uuid"].includes(words.at(-1)) &&
    words.filter((word) => word === "id").length < 2
  );
};
/** The same for a filter, where the relation itself will do: where: { team: { … } }. */
const ownerFilter = (name) =>
  ownerField(name) || ["user", "owner", "team", "company", "tenant", "organization", "workspace"].includes(name);

/** permissions.ts, order-policy.ts, guards.ts, but not use-leave-guard.ts or tax-rules.ts */
const namedForPermissions = (path, how) => {
  const words = wordsOf(
    path
      .split("/")
      .pop()
      .replace(/\.\w+$/, ""),
  );
  const about = /^(permissions?|polic(y|ies)|abilit(y|ies)|authz|authori[sz]ation|rbac|acl)$/;
  const alone = words.length === 1 && /^(access|rules|guards?)$/.test(words[0]);
  return alone || (words.length > 0 && words[how]((word) => about.test(word)));
};

/** "isLoggedIn" and "is_logged_in" are both ["is", "logged", "in"]. */
export const wordsOf = (name) =>
  String(name ?? "")
    .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
    .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean)
    .map((word) => word.toLowerCase());

const oneLine = (text, length = 110) => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > length ? `${flat.slice(0, length - 1)}…` : flat;
};

/**
 * @param {typeof import("typescript")} ts
 * @param {{ path: string, text: string }[]} files
 * @param {{ asks?: string[], guards?: string[], ignore?: string[], everyCell?: boolean }} [options]
 *   asks and guards: names of your own functions; ignore: names that are no rules in your app.
 * @returns {{ rules: Rule[], unsure: { path: string, line: number, code: string, why: string }[] }}
 *
 * @typedef {{ path: string, line: number, kind: string, code: string, does: string,
 *   start: number, end: number, replacement: string }} Rule
 */
export function findRules(ts, files, options = {}) {
  const K = ts.SyntaxKind;
  const ignored = new Set(options.ignore ?? []);
  const askNames = new Set(options.asks ?? []);
  const guardNames = new Set(options.guards ?? []);
  // Guards known by what they do, not by their name.
  const learned = new Set();
  const sources = files.map(({ path, text }) => ({
    path,
    text,
    tree: ts.createSourceFile(path, text, ts.ScriptTarget.Latest, true),
    // A hidden button is no rule: in a component only what stops the request counts.
    component: /\.[jt]sx$/.test(path) && !namedForPermissions(path, "every"),
    permissions: namedForPermissions(path, /\.[jt]sx$/.test(path) ? "every" : "some"),
    // Variables that hold an answer: const mine = order.ownerId === user.id
    answers: new Set(),
    // Variables that only sound like one: const canShare = "share" in navigator
    others: new Set(),
  }));

  // Reading expressions ------------------------------------------------------------------------------------------

  const unwrap = (node) => {
    let at = node;
    while (
      at &&
      (ts.isParenthesizedExpression(at) ||
        ts.isAsExpression(at) ||
        ts.isNonNullExpression(at) ||
        ts.isSatisfiesExpression(at) ||
        ts.isAwaitExpression(at) ||
        ts.isVoidExpression(at))
    )
      at = at.expression;
    return at;
  };
  const nameOf = (node) => {
    const at = unwrap(node);
    if (!at) return "";
    if (ts.isIdentifier(at)) return at.text;
    if (ts.isPropertyAccessExpression(at)) return at.name.text;
    if (ts.isElementAccessExpression(at))
      return ts.isStringLiteralLike(at.argumentExpression) ? at.argumentExpression.text : nameOf(at.expression);
    if (ts.isCallExpression(at)) return nameOf(at.expression);
    return "";
  };
  /** The name of a called function, or nothing for a method that every array has. */
  const calledName = (call) => {
    const name = nameOf(call.expression);
    return COLLECTION.has(name) && !ts.isIdentifier(unwrap(call.expression)) ? "" : name;
  };
  /** Every name on the way to a value: session.user.id is ["session", "user", "id"]. */
  const pathOf = (node) => {
    const at = unwrap(node);
    if (!at) return [];
    if (ts.isIdentifier(at)) return [at.text];
    if (at.kind === K.ThisKeyword) return ["this"];
    if (ts.isPropertyAccessExpression(at)) return [...pathOf(at.expression), at.name.text];
    if (ts.isElementAccessExpression(at))
      return [
        ...pathOf(at.expression),
        ...(ts.isStringLiteralLike(at.argumentExpression) ? [at.argumentExpression.text] : []),
      ];
    if (ts.isCallExpression(at)) return pathOf(at.expression);
    return [];
  };
  const chain = (node, operator) => {
    const at = unwrap(node);
    return at && ts.isBinaryExpression(at) && at.operatorToken.kind === operator
      ? [...chain(at.left, operator), ...chain(at.right, operator)]
      : [node];
  };
  const isAnd = (node) => ts.isBinaryExpression(node) && node.operatorToken.kind === K.AmpersandAmpersandToken;
  const isOr = (node) => ts.isBinaryExpression(node) && node.operatorToken.kind === K.BarBarToken;
  const isEquality = (node) =>
    ts.isBinaryExpression(node) &&
    [K.EqualsEqualsEqualsToken, K.ExclamationEqualsEqualsToken, K.EqualsEqualsToken, K.ExclamationEqualsToken].includes(
      node.operatorToken.kind,
    );
  const isNothing = (node) => {
    const at = unwrap(node);
    return !at || at.kind === K.NullKeyword || (ts.isIdentifier(at) && at.text === "undefined");
  };
  const isLiteral = (node) => ts.isLiteralExpression(unwrap(node)) || isNothing(node);

  const namedAsk = (name) => {
    if (!name || ignored.has(name)) return false;
    if (askNames.has(name)) return true;
    const words = wordsOf(name);
    if (words.some((word) => THINGS.has(word))) return false;
    if (["can", "may", "cannot", "cant"].includes(words[0])) return true;
    if (["is", "has", "was", "are"].includes(words[0])) return words.slice(1).some((word) => PERMISSION.has(word));
    return (
      words.length === 1 && ["allowed", "permitted", "authorized", "authorised", "authenticated"].includes(words[0])
    );
  };
  const namedGuard = (name) => {
    if (!name || ignored.has(name)) return false;
    if (guardNames.has(name)) return true;
    const words = wordsOf(name);
    if (words.length === 1) return GUARDS_ALONE.has(words[0]);
    if (words.slice(1).some((word) => DOES_MORE.has(word) || THINGS.has(word))) return false;
    return GUARD_VERBS.has(words[0]) && words.slice(1).some((word) => GUARDED.has(word));
  };
  const namesRole = (node) => ["role", "roles"].includes(wordsOf(nameOf(node)).at(-1));
  /** order.ownerId, item.createdBy, row.company_id */
  const namesOwner = (node) => ownerField(nameOf(node));
  /** user.id, session.user.id, actor.id: the id of the one who asks, not of any member of a list. */
  const namesPerson = (node) => {
    const path = pathOf(node);
    const field = wordsOf(path.at(-1));
    return (
      path.length > 1 &&
      (["id", "uid", "sub"].includes(field.join("")) ||
        (field.at(-1) === "id" && ["user", "account"].includes(field[0]))) &&
      wordsOf(path.at(-2)).every((word) => PERSON.has(word))
    );
  };
  /** "admin", Role.ADMIN, ADMIN_ROLE or requiredRole: a role to compare with, not another person's role. */
  const fixedRole = (node) => {
    const at = unwrap(node);
    if (ts.isStringLiteralLike(at)) return true;
    const path = pathOf(at);
    if (/^[A-Z]/.test(path[0] ?? "")) return true;
    return wordsOf(path.at(-1)).some((word) => ["required", "needed", "allowed", "minimum", "min"].includes(word));
  };
  const compares = (node) => {
    const sides = [node.left, node.right];
    if (sides.some(isNothing)) return false;
    if (sides.some(namesRole)) return sides.some(fixedRole);
    if (sides.some(isLiteral)) return false;
    // A record's field, not a variable: order.ownerId === id asks whose it is, order.id === ownerId finds one.
    return sides.some((side) => !ts.isIdentifier(unwrap(side)) && namesOwner(side)) || sides.some(namesPerson);
  };
  const bodyOf = (node) => {
    const at = unwrap(node);
    if (!at || !(ts.isArrowFunction(at) || ts.isFunctionExpression(at))) return null;
    if (!ts.isBlock(at.body)) return at.body;
    const only = at.body.statements.length === 1 && at.body.statements[0];
    return only && ts.isReturnStatement(only) ? (only.expression ?? null) : null;
  };

  /** Does the expression ask whether somebody may do something? */
  const asks = (node, source) => {
    const at = unwrap(node);
    if (!at) return false;
    if (ts.isPrefixUnaryExpression(at) && at.operator === K.ExclamationToken) return asks(at.operand, source);
    if (isAnd(at) || isOr(at)) return asks(at.left, source) || asks(at.right, source);
    if (isEquality(at)) {
      const flag = [at.left, at.right].find((side) => [K.TrueKeyword, K.FalseKeyword].includes(unwrap(side)?.kind));
      return flag ? asks(flag === at.left ? at.right : at.left, source) : compares(at);
    }
    if (ts.isIdentifier(at)) return source.answers.has(at.text) || (namedAsk(at.text) && !source.others.has(at.text));
    if (ts.isPropertyAccessExpression(at)) return namedAsk(at.name.text);
    if (ts.isElementAccessExpression(at)) return namedAsk(nameOf(at));
    if (!ts.isCallExpression(at)) return false;
    const name = calledName(at);
    if (namedAsk(name)) return true;
    // canFor(actor)("order.read", order)
    if (ts.isCallExpression(at.expression)) return asks(at.expression, source);
    if (name === "Boolean") return at.arguments.length === 1 && asks(at.arguments[0], source);
    if (!ts.isPropertyAccessExpression(at.expression)) return false;
    const method = at.expression.name.text;
    // user.permissions.has("order.edit"), ["admin", "owner"].includes(user.role)
    if (["includes", "has", "indexOf"].includes(method))
      return (
        pathOf(at.expression.expression).some((part) => wordsOf(part).some((word) => HOLDERS.has(word))) ||
        at.arguments.some(namesRole)
      );
    // team.members.some((member) => member.userId === user.id)
    if (["some", "every", "find"].includes(method)) {
      const body = bodyOf(at.arguments[0]);
      return Boolean(body) && !looksUp(at.arguments[0], body) && asks(body, source);
    }
    return false;
  };
  /** companies.find((company) => company.id === order.companyId) finds a record, it asks nothing. */
  const looksUp = (callback, body) => {
    const at = unwrap(body);
    const [parameter] = unwrap(callback).parameters;
    if (!parameter || !isEquality(at)) return false;
    return [at.left, at.right].some((side) => {
      const path = pathOf(side);
      if (path.at(-1) !== "id") return false;
      return ts.isIdentifier(parameter.name) ? path.length === 2 && path[0] === parameter.name.text : path.length === 1;
    });
  };
  const negated = (node) => {
    const at = unwrap(node);
    if (!at) return false;
    if (ts.isPrefixUnaryExpression(at) && at.operator === K.ExclamationToken) return true;
    if (isEquality(at)) {
      const flag = [at.left, at.right].map((side) => unwrap(side)?.kind).find((kind) => kind === K.FalseKeyword);
      if (flag)
        return at.operatorToken.kind === K.EqualsEqualsEqualsToken || at.operatorToken.kind === K.EqualsEqualsToken;
      return [K.ExclamationEqualsEqualsToken, K.ExclamationEqualsToken].includes(at.operatorToken.kind);
    }
    return ["cannot", "cant"].includes(wordsOf(nameOf(at))[0]);
  };

  // Reading statements -------------------------------------------------------------------------------------------

  const statementsOf = (node) => (ts.isBlock(node) ? [...node.statements] : [node]);
  /** Does this branch turn the person away? */
  const refuses = (branch) => {
    const statements = statementsOf(branch);
    if (statements.some(ts.isThrowStatement)) return true;
    const last = statements.at(-1);
    if (!last) return false;
    if (ts.isReturnStatement(last)) {
      if (!last.expression) return true;
      const at = unwrap(last.expression);
      if (at.kind === K.FalseKeyword || isNothing(at)) return true;
      if (ts.isArrayLiteralExpression(at) && !at.elements.length) return true;
      if (REFUSAL_WORDS.test(last.getText())) return true;
      return ts.isCallExpression(at) && LEAVING_CALL.has(nameOf(at.expression));
    }
    if (ts.isExpressionStatement(last)) {
      const at = unwrap(last.expression);
      return ts.isCallExpression(at) && (LEAVING_CALL.has(nameOf(at.expression)) || REFUSAL_WORDS.test(at.getText()));
    }
    return false;
  };
  /** Does the branch say that it is about permission? Only its last words count, not a whole page inside it. */
  const saysRefusal = (branch, condition) => {
    const statements = statementsOf(branch);
    const last = statements.at(-1);
    const bare = last && ts.isReturnStatement(last) && !last.expression;
    const said = [bare ? statements.at(-2) : null, last].filter(Boolean);
    const value = last && ts.isReturnStatement(last) && last.expression ? unwrap(last.expression) : null;
    if (value && (ts.isJsxElement(value) || ts.isJsxSelfClosingElement(value) || ts.isJsxFragment(value))) return false;
    const text = said.map((statement) => statement.getText()).join(" ");
    const asked = condition.getText();
    // "Method not allowed" is about the request, not about the person.
    if (REFUSAL_WORDS.test(text) && !/\bmethod\b/i.test(asked)) return true;
    // if (!session) redirect("/login"), but not if (session) redirect(AFTER_LOGIN)
    return TO_LOGIN.test(text) && (/!|\bnull\b|\bundefined\b/.test(asked) || /protect|private/i.test(asked));
  };
  const functionName = (node) => {
    if (node.name && ts.isIdentifier(node.name)) return node.name.text;
    const parent = node.parent;
    if (parent && (ts.isVariableDeclaration(parent) || ts.isPropertyAssignment(parent)) && parent.initializer === node)
      return ts.isIdentifier(parent.name) || ts.isStringLiteralLike(parent.name) ? parent.name.text : "";
    return "";
  };
  const returnsOf = (node) => {
    if (!node.body) return [];
    if (!ts.isBlock(node.body)) return [node.body];
    const found = [];
    const visit = (at) => {
      if (ts.isFunctionLike(at)) return;
      if (ts.isReturnStatement(at) && at.expression) found.push(at.expression);
      ts.forEachChild(at, visit);
    };
    visit(node.body);
    return found;
  };
  const isBoolean = (node) => [K.TrueKeyword, K.FalseKeyword].includes(unwrap(node)?.kind);

  // First look: names the app itself gives to its questions, guards and answers -----------------------------------

  const eachNode = (tree, visit) => {
    const walk = (node) => {
      visit(node);
      ts.forEachChild(node, walk);
    };
    walk(tree);
  };
  for (let round = 0, before = -1; round < 4; round += 1) {
    const known = askNames.size + guardNames.size + sources.reduce((sum, source) => sum + source.answers.size, 0);
    if (known === before) break;
    before = known;
    for (const source of sources) {
      source.others.clear();
      eachNode(source.tree, (node) => {
        if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.initializer &&
          !ts.isCallExpression(unwrap(node.initializer)) &&
          asks(node.initializer, source)
        )
          source.answers.add(node.name.text);
        else if (
          ts.isVariableDeclaration(node) &&
          ts.isIdentifier(node.name) &&
          node.initializer &&
          !ts.isCallExpression(unwrap(node.initializer))
        )
          source.others.add(node.name.text);
        if (!ts.isFunctionLike(node) || !node.body) return;
        const name = functionName(node);
        if (!name || ignored.has(name)) return;
        const returns = returnsOf(node);
        if (
          returns.some((value) => asks(value, source)) &&
          returns.every((value) => isBoolean(value) || asks(value, source))
        )
          askNames.add(name);
        // A guard does nothing but refuse: function check(actor, action) { if (!can(actor, action)) throw … }
        if (!ts.isBlock(node.body)) return;
        const statements = [...node.body.statements];
        const refusals = statements.filter(
          (statement) => ts.isIfStatement(statement) && refuses(statement.thenStatement),
        );
        const others = statements.filter(
          (statement) =>
            !refusals.includes(statement) &&
            !ts.isVariableStatement(statement) &&
            !(
              ts.isReturnStatement(statement) &&
              (!statement.expression || ts.isIdentifier(unwrap(statement.expression)))
            ),
        );
        if (!others.length && refusals.some((statement) => asks(statement.expression, source))) {
          if (!namedGuard(name)) learned.add(name);
          guardNames.add(name);
        }
      });
    }
  }

  // Second look: the rules ----------------------------------------------------------------------------------------

  const rules = [];
  const unsure = [];
  const lineOf = (source, position) => source.tree.getLineAndCharacterOfPosition(position).line + 1;
  const add = (source, kind, shown, node, replacement, does) =>
    rules.push({
      path: source.path,
      line: lineOf(source, node.getStart()),
      kind,
      code: oneLine(typeof shown === "string" ? shown : shown.getText()),
      does,
      start: node.getStart(),
      end: node.getEnd(),
      replacement,
    });

  /** Is the function there to answer "may they?" */
  const answers = (node, source) => {
    if (source.component && !source.permissions) return null;
    const name = functionName(node);
    if (name && namedAsk(name)) return "by name";
    if (source.permissions) return "by file";
    // const policies = { "comment:delete": (user, comment) => … }
    let inTable = false;
    for (let up = node.parent; up; up = up.parent) {
      if (ts.isVariableDeclaration(up) && ts.isIdentifier(up.name))
        return inTable && wordsOf(up.name.text).some((word) => RULE_BOOKS.has(word)) ? "by table" : null;
      if (ts.isObjectLiteralExpression(up)) inTable = true;
      else if (!ts.isPropertyAssignment(up) && unwrap(up) === up) return null;
    }
    return null;
  };
  /** An expression that is true or false on its face, not a record or a response. */
  const yesOrNo = (node, source) => {
    const at = unwrap(node);
    if (isBoolean(at) || isEquality(at)) return true;
    if (isAnd(at) || isOr(at)) {
      const last = unwrap(at.right);
      const fallback = ts.isArrayLiteralExpression(last) || ts.isObjectLiteralExpression(last) || isLiteral(last);
      return !fallback;
    }
    if (ts.isPrefixUnaryExpression(at) && at.operator === K.ExclamationToken) return true;
    if (ts.isBinaryExpression(at))
      return [
        K.GreaterThanToken,
        K.LessThanToken,
        K.GreaterThanEqualsToken,
        K.LessThanEqualsToken,
        K.InKeyword,
      ].includes(at.operatorToken.kind);
    if (ts.isCallExpression(at) && ["includes", "has", "some", "every", "Boolean"].includes(nameOf(at.expression)))
      return true;
    return asks(at, source);
  };

  /** What a function that answers gives back: every part of an "and" is a rule, everything else is one rule. */
  const answer = (source, expression, inRefusal, how) => {
    const at = unwrap(expression);
    if (!at || at.kind === K.TrueKeyword || ts.isFunctionLike(at)) return false;
    if (at.kind === K.FalseKeyword) {
      if (!inRefusal) add(source, "answer", "return false", expression, "true", "what no other rule allows is allowed");
      return true;
    }
    const direct =
      how === "by name" && (ts.isIdentifier(at) || ts.isCallExpression(at) || ts.isConditionalExpression(at));
    const called = ts.isCallExpression(at) ? pathOf(at.expression) : [];
    if (["next", "res", "reply", "response", "Response", "NextResponse", "redirect"].includes(called[0])) return false;
    if (!direct && !yesOrNo(at, source)) return false;
    if (isAnd(at))
      for (const part of chain(at, K.AmpersandAmpersandToken))
        add(source, "condition", part, part, "true", "this condition always holds");
    else add(source, "answer", `return ${expression.getText()}`, expression, "true", "the answer is always yes");
    return true;
  };

  const visitCondition = (source, condition, refusing) => {
    const at = unwrap(condition);
    if (
      refusing ||
      negated(at) ||
      (isAnd(at) && chain(at, K.AmpersandAmpersandToken).some((p) => negated(p) && asks(p, source)))
    ) {
      const parts = isOr(at) ? chain(at, K.BarBarToken).filter((part) => asks(part, source)) : [];
      for (const part of parts.length ? parts : [condition])
        add(
          source,
          "refusal",
          part.parent === condition.parent || !parts.length ? `if (${condition.getText()})` : part,
          part,
          "false",
          "nobody is refused here",
        );
      return;
    }
    const parts = isAnd(at) ? chain(at, K.AmpersandAmpersandToken).filter((part) => asks(part, source)) : [condition];
    for (const part of parts) add(source, "condition", part, part, "true", "this condition always holds");
  };

  const everybody = "the records of everybody are read or changed";
  /** Takes the owner's or the company's field out of a query's object: { id, companyId } becomes { id }. */
  const withoutOwner = (source, object, mayBeEmpty) => {
    for (const property of object.properties) {
      const name = property.name && !ts.isComputedPropertyName(property.name) ? property.name.text : "";
      if (!ownerFilter(name) || ignored.has(name) || (object.properties.length < 2 && !mayBeEmpty)) continue;
      const comma = /^\s*,/.exec(source.text.slice(property.getEnd()))?.[0] ?? "";
      cut(
        source,
        "filter",
        `{ … ${property.getText()} }`,
        property,
        property.getStart(),
        property.getEnd() + comma.length,
      );
    }
  };
  /** Takes characters out of the file, with a comma or a dot that would be left over. */
  const cut = (source, kind, shown, node, start, end, does = everybody) =>
    rules.push({
      path: source.path,
      line: lineOf(source, node.getStart()),
      kind,
      code: oneLine(shown),
      does,
      start,
      end,
      replacement: "",
    });
  /** The name of the call an object is an argument of: findMany in orders.findMany({ where: { … } }). */
  const callAround = (node) => {
    let up = node.parent;
    while (up && !ts.isCallExpression(up) && !ts.isStatement(up)) up = up.parent;
    return up && ts.isCallExpression(up) ? nameOf(up.expression) : "";
  };

  const visitQuery = (source, node) => {
    // Prisma: where: { id, companyId }
    if (ts.isPropertyAssignment(node) && nameOf(node.name) === "where") {
      const object = unwrap(node.initializer);
      if (ts.isObjectLiteralExpression(object)) withoutOwner(source, object, MANY.has(callAround(node)));
    }
    if (!ts.isCallExpression(node)) return;
    const name = nameOf(node.expression);
    const [first] = node.arguments;
    const method = ts.isPropertyAccessExpression(node.expression) ? node.expression : null;
    // Mongoose: Order.findOne({ _id: id, companyId })
    if (method && MONGO.has(name) && first && ts.isObjectLiteralExpression(unwrap(first)))
      withoutOwner(source, unwrap(first), !/One|exists/.test(name));
    // Drizzle: where(and(eq(orders.id, id), eq(orders.companyId, companyId))), where(eq(orders.companyId, companyId))
    if (name === "and" || (name === "where" && node.arguments.length === 1))
      for (const part of node.arguments)
        if (
          ts.isCallExpression(part) &&
          nameOf(part.expression) === "eq" &&
          part.arguments.length === 2 &&
          namesOwner(part.arguments[0])
        )
          add(source, "filter", part, part, "undefined", everybody);
    // Supabase: .eq("company_id", companyId). Firebase: .where("companyId", "==", companyId) and query(…, where(…))
    const field = first && ts.isStringLiteralLike(first) ? first.text : "";
    if (
      !ownerField(field) ||
      !(name === "eq" ? node.arguments.length === 2 : name === "where" && node.arguments.length === 3)
    )
      return;
    if (method)
      cut(
        source,
        "filter",
        `.${source.text.slice(method.name.getStart(), node.getEnd())}`,
        method.name,
        method.expression.getEnd(),
        node.getEnd(),
      );
    else if (ts.isCallExpression(node.parent) && node.parent.arguments.indexOf(node) > 0) {
      const before = node.parent.arguments[node.parent.arguments.indexOf(node) - 1];
      cut(source, "filter", node.getText(), node, before.getEnd(), node.getEnd());
    }
  };

  const visitMiddleware = (source, node) => {
    if (!ts.isPropertyAccessExpression(node.expression) || !HTTP.has(node.expression.name.text)) return;
    // api.interceptors.request.use(authInterceptor) belongs to the client and guards nothing.
    if (pathOf(node.expression).includes("interceptors")) return;
    const args = [...node.arguments];
    const isGuard = (arg) => {
      const at = unwrap(arg);
      if (!ts.isIdentifier(at) && !ts.isCallExpression(at) && !ts.isPropertyAccessExpression(at)) return false;
      const name = nameOf(at);
      return (
        namedGuard(name) ||
        namedAsk(name) ||
        wordsOf(name).some((word) => ["auth", "authenticate", "authorize"].includes(word))
      );
    };
    args.forEach((arg, index) => {
      if (!isGuard(arg) || (index === 0 && node.expression.name.text !== "use")) return;
      const handlers = args.filter((other) => other !== arg && !ts.isStringLiteralLike(unwrap(other)));
      const shown = `${node.expression.getText()}(… ${oneLine(arg.getText(), 60)} …)`;
      if (!handlers.length) {
        // app.use("/admin", requireAdmin) guards everything after it: the whole line goes.
        if (ts.isExpressionStatement(node.parent))
          add(source, "middleware", shown, node.parent, ";", "everybody gets in");
        return;
      }
      const last = index === args.length - 1;
      if (last && node.expression.name.text !== "use") return;
      const from = last ? args[index - 1].getEnd() : arg.getStart();
      const to = last ? arg.getEnd() : args[index + 1].getStart();
      cut(source, "middleware", shown, arg, from, to, "everybody gets in");
    });
  };

  // const rolePermissions = { member: ["order.read"], admin: ["order.read", "order.approve"] }
  const visitTable = (source, node) => {
    if (!ts.isVariableDeclaration(node) || !ts.isIdentifier(node.name) || !node.initializer) return;
    if (!wordsOf(node.name.text).some((word) => TABLES.has(word)) || ignored.has(node.name.text)) return;
    const object = unwrap(node.initializer);
    if (!ts.isObjectLiteralExpression(object) || object.properties.length < 2) return;
    const constants = new Map();
    eachNode(source.tree, (at) => {
      if (ts.isVariableDeclaration(at) && ts.isIdentifier(at.name) && at.initializer)
        constants.set(at.name.text, at.initializer);
    });
    /** The values of a row, by their text; null when they cannot be read from the file. */
    const valuesOf = (value, depth = 0) => {
      const at = unwrap(value);
      if (!at || depth > 4) return null;
      if (ts.isIdentifier(at)) return constants.has(at.text) ? valuesOf(constants.get(at.text), depth + 1) : null;
      if (ts.isNewExpression(at) && nameOf(at.expression) === "Set") return valuesOf(at.arguments?.[0], depth + 1);
      if (!ts.isArrayLiteralExpression(at)) return null;
      const found = [];
      for (const element of at.elements) {
        if (!ts.isSpreadElement(element)) found.push(element.getText().replace(/\s+/g, " "));
        else {
          const spread = valuesOf(element.expression, depth + 1);
          if (!spread) return null;
          found.push(...spread);
        }
      }
      return found;
    };
    const rows = object.properties
      .filter((property) => ts.isPropertyAssignment(property) || ts.isShorthandPropertyAssignment(property))
      .map((property) => {
        const value = ts.isPropertyAssignment(property) ? property.initializer : property.name;
        return { name: property.name.getText(), property, value, values: valuesOf(value) };
      })
      .filter((row) => row.values);
    if (rows.length < 2) return;
    const all = [...new Set(rows.flatMap((row) => row.values))];
    let gaps = all.flatMap((value) => rows.filter((row) => !row.values.includes(value)).map((row) => ({ row, value })));
    // A large table: each action goes to one role that lacks it, the one with the fewest, unless every cell is asked for.
    if (gaps.length > 30 && !options.everyCell) {
      const seen = new Set();
      gaps = gaps
        .sort((a, b) => a.row.values.length - b.row.values.length)
        .filter(({ value }) => !seen.has(value) && seen.add(value));
    }
    for (const { row, value } of gaps) {
      const text = row.value.getText();
      const inner = unwrap(row.value);
      const isSet = ts.isNewExpression(inner);
      const next = isSet ? `new Set([...(${text}), ${value}])` : `[...(${text}), ${value}]`;
      add(
        source,
        "table",
        `${row.name} also gets ${oneLine(value, 70)}`,
        row.property,
        `${row.name}: ${next}`,
        "the role gets an action it does not have",
      );
    }
  };

  const visit = (source, node, inside = { answering: null, refusal: false }) => {
    // A function: does it answer, and is anything in it a rule?
    if (ts.isFunctionLike(node)) {
      const how = answers(node, source) ?? (inside.answering && "by place");
      const next = { answering: how, refusal: false };
      if (how && node.body && !ts.isBlock(node.body) && answer(source, node.body, false, how)) return;
      ts.forEachChild(node, (child) => visit(source, child, next));
      return;
    }
    if (ts.isIfStatement(node)) {
      const refusing = refuses(node.thenStatement);
      const asked = asks(node.expression, source);
      const said = refusing && saysRefusal(node.thenStatement, node.expression);
      // In a component only a refusal that stops the page or the request counts, not an "if" that hides a control.
      const counts = source.component
        ? refusing && (said || (asked && statementsOf(node.thenStatement).some(ts.isThrowStatement)))
        : asked || said || (inside.answering && inside.answering !== "by place" && refusing);
      if (counts) visitCondition(source, node.expression, refusing);
      else visit(source, node.expression, inside);
      visit(source, node.thenStatement, { ...inside, refusal: refusing });
      if (node.elseStatement) visit(source, node.elseStatement, inside);
      return;
    }
    if (ts.isReturnStatement(node) && node.expression && inside.answering)
      if (answer(source, node.expression, inside.refusal, inside.answering)) return;

    if (ts.isExpressionStatement(node)) {
      const at = unwrap(node.expression);
      const name = ts.isCallExpression(at) ? calledName(at) : "";
      if (name && (namedGuard(name) || wordsOf(name)[0] === "cannot")) {
        add(source, "guard", node, node, ";", "nothing is checked here");
        return;
      }
    }
    if (
      ts.isDecorator(node) &&
      wordsOf(nameOf(node.expression)).some((word) =>
        /^(roles?|guards|auth|authorized|permissions?|policies)$/.test(word),
      )
    ) {
      add(source, "guard", node, node, "", "nothing is checked here");
      return;
    }
    if (ts.isCallExpression(node)) visitMiddleware(source, node);
    visitQuery(source, node);
    visitTable(source, node);

    if (!source.component) {
      if (ts.isVariableDeclaration(node) && node.initializer) {
        const at = unwrap(node.initializer);
        // const user = await requireAdmin(): what it gives back is needed, so it cannot go on its own.
        if (ts.isCallExpression(at) && namedGuard(calledName(at)) && !learned.has(calledName(at)))
          unsure.push({
            path: source.path,
            line: lineOf(source, node.getStart()),
            code: oneLine(node.getText()),
            why: "its result is used",
          });
        // const mine = order.ownerId === user.id is tried where it is used.
        if (ts.isIdentifier(node.name) && source.answers.has(node.name.text)) return;
      }
      if (ts.isConditionalExpression(node) && asks(node.condition, source)) {
        const closed = negated(node.condition);
        add(
          source,
          "condition",
          `${node.condition.getText()} ? …`,
          node.condition,
          closed ? "false" : "true",
          "this condition always holds",
        );
        visit(source, node.whenTrue, inside);
        visit(source, node.whenFalse, inside);
        return;
      }
      if (isAnd(node)) {
        const parts = chain(node, K.AmpersandAmpersandToken);
        const asking = parts.filter((part) => asks(part, source) && !(negated(part) && !isEquality(unwrap(part))));
        for (const part of parts)
          if (asking.includes(part)) add(source, "condition", part, part, "true", "this condition always holds");
          else visit(source, part, inside);
        return;
      }
      // orders.filter((order) => order.ownerId === user.id)
      if (
        ts.isCallExpression(node) &&
        nameOf(node.expression) === "filter" &&
        ts.isPropertyAccessExpression(node.expression)
      ) {
        const body = bodyOf(node.arguments[0]);
        if (body && !isAnd(unwrap(body)) && !looksUp(node.arguments[0], body) && asks(body, source)) {
          add(
            source,
            "filter",
            `.filter(${node.arguments[0].getText()})`,
            body,
            "true",
            "the records of everybody are read",
          );
          visit(source, node.expression.expression, inside);
          return;
        }
      }
    }
    ts.forEachChild(node, (child) => visit(source, child, inside));
  };
  for (const source of sources) visit(source, source.tree);

  // One place, one rule: the same characters are never taken out twice.
  const seen = new Set();
  return {
    rules: rules
      .filter((rule) => {
        const key = `${rule.path}:${rule.start}:${rule.end}:${rule.replacement}`;
        return !seen.has(key) && seen.add(key);
      })
      .sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : a.start - b.start)),
    unsure,
  };
}

/** The file without the rule. */
export const withoutRule = (text, rule) => text.slice(0, rule.start) + rule.replacement + text.slice(rule.end);
