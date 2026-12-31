# **CSE470 Project Proposal: TrueLabel — Food Quality, Safety & Diet Platform**

Group 7 \| Revised draft, Nov 12, 2026

## **Abstract**

TrueLabel is a food-only web platform that helps consumers evaluate packaged food and beverages before buying or consuming them, and then helps them act on what they have eaten. It computes a transparent Food Quality Score from ingredient and additive analysis, nutrition-label evaluation, manufacturer and certification records, batch and expiry checks, recall status, and credibility-weighted community feedback.

Consumers build a food preference profile (allergies, dietary requirements, nutrition goals), scan barcodes or photograph labels, compare foods, and receive ingredient and allergen warnings. New in this revision, they can also log what they eat, be alerted when something they already ate turns out to be harmful (for example after a recall), receive a rule-based recovery diet plan, and generate an overall weekly diet plan built from real catalog foods. A community portal lets users share food experiences, and a health and food blog/vlog lets TrueLabel admins publish educational content. Manufacturers manage their own products, batches and food-safety documents. Inspectors review evidence and issue recalls. Administrators maintain food rules, diet templates, and content.

The system uses NestJS, server-rendered Handlebars views, and PostgreSQL, organised into feature areas using the Model-View-Controller (MVC) pattern. A separate Python service performs OCR on food labels and returns extracted text for user confirmation.

## **Problem statement, users and goals**

Food labels are hard to interpret, allergens are easy to overlook, nutrition values are hard to compare, and consumers struggle to identify expired, recalled, counterfeit, or mislabelled foods. Even when a problem is found, people who already ate the product get no guidance. Online reviews are unreliable and unstructured. TrueLabel brings these food-specific signals into one explainable platform and connects them to what the user actually consumed. It does not replace official food-safety advice, medical advice, or laboratory testing.

**Target users**

* Consumers and households comparing packaged foods, including people managing allergies, dietary requirements, or nutrition goals.  
* Food manufacturers and brands that maintain accurate product information and submit verifiable food-safety documents.  
* Food-safety inspectors and nutrition experts who review evidence, investigate reports, and answer questions.  
* Administrators who maintain food rules, diet templates, moderation, and blog content.

**System goals**

* Give each food an explainable 0–100 Food Quality Score with a visible component breakdown.  
* Help users inspect ingredients, allergens, nutrition, certifications, batches, expiry dates, and recalls.  
* Surface food-safety concerns through reports, investigations, and alerts.  
* Personalise warnings, comparisons and diet plans using the user's declared profile.  
* Detect harmful intake, including retroactively, and guide the user safely.  
* Keep every score, plan, and moderation decision traceable to a rule, template, document, or report.

## **User roles and permissions**

| Role | Can do | Cannot do |
| :---- | :---- | :---- |
| Guest | Search foods, view public scores and breakdowns, ingredients, public reviews, community posts and blog articles | Post, review, report, save foods, log intake, or personalise warnings |
| Consumer | All guest actions, plus preference profile, comparisons, barcode and batch checks, reviews, reports, intake log, diet plans, community posts/comments/reactions, questions, watchlist, scan history | Edit official product records, scoring rules, or blog content |
| Manufacturer | Manage own products and batches, submit certificates and lab reports, reply to reviews | Edit another manufacturer's products or approve own documents |
| Food-safety Inspector / Expert | Review documents, investigate reports, issue recalls/advisories, answer questions in the community portal with an expert badge, review diet templates | Change scoring weights or manage accounts |
| Admin | Manage users and roles, food rules, scoring weights, diet templates, moderation (reviews, posts, comments), blog/vlog publishing, analytics | Approve documents on an inspector's behalf without an audit entry |

## **Functional requirements**

| ID | Requirement | Satisfied by |
| :---- | :---- | :---- |
| FR1 | Consumers can find foods and understand an explainable score | F01, F03, F04, F05 |
| FR2 | Product records are accurate, versioned, and maintained by accountable parties | F01, F06, F21 |
| FR3 | A food product, batch, certification, and document can be checked | F06, F07 |
| FR4 | Food-safety concerns can be reported, investigated, and surfaced quickly | F08, F13, F14 |
| FR5 | Community feedback is credible, moderated, and supplemented by expert input | F11, F12, N5 |
| FR6 | Warnings and recommendations fit the user's declared dietary profile | F16, F17, F18 |
| FR7 | Users can follow foods and receive relevant change alerts | F20 |
| FR8 | Administrators can monitor activity and tune scoring rules | F10, F03, F04 |
| FR9 | Ingredient and nutrition data can be extracted from a label photo | F24 |
| FR10 | Users can track intake, be told when past intake was harmful, and follow safe diet plans | N1, N2, N3, N4 |
| FR11 | Users can share food experiences and read admin-published health content | N5, N6 |

## **Features**

There are 24 features: 20 core and four modular buffer features (F21, F24, N3, N6). Each includes a rule, workflow, state, or calculation that can be demonstrated and tested. Changes from the previous draft: F02 merged into F01; F09 merged into F06; F19 merged into F18; F15 merged into N5; F22 and F23 dropped (the weekly digest becomes an optional setting in F20); N1–N6 added.

### **Group A: Food catalog, scoring and content (Member A)**

| ID | Feature | What it does | Acceptance criteria | Status |
| :---- | :---- | :---- | :---- | :---- |
| F01 | Food catalog management and discovery | Manufacturers and admins create, edit, archive foods with category, barcode, ingredients, nutrition, images, batches. Consumers search by name, brand, or barcode and filter by category, score range, dietary tags, certification. | Manufacturers edit only own foods; duplicate barcodes rejected; archived records hidden from discovery but kept in history; barcode search returns the food or a request-to-add page; combined filters work and paginate. | **Done** (Sprint 1) |
| F03 | Ingredient, additive, and allergen analysis | Matches each declared ingredient/additive against the admin-maintained food rule base (allergen tags, additive status, category rules). | Each ingredient has a rule-based status and explanation; unknown ingredients are separated; rule changes trigger recalculation. | **Done** (Sprint 2) |
| F04 | Food Quality Score computation | Combines ingredient/allergen transparency, nutrition profile, verification, recall status, and community feedback into a 0–100 score using admin-configured weights. | Components and weights visible; breakdown reproducible; score history stored and recalculated after relevant changes. | **Done** (Sprint 2) |
| F05 | Food comparison | Compares up to three foods in the same category by ingredients, allergens, nutrition per 100 g/ml, certifications, score components. | Cross-category comparison blocked; serving bases labelled; differences and component leaders highlighted. | **Done** (Sprint 3) |
| F21 | Formulation and label change tracking | Stores versions of ingredient lists and nutrition labels and shows differences. | New allergens or flagged additives highlighted; version history viewable; new versions rescored without overwriting old snapshots. | **Done** (Sprint 3) |
| N6 | Health and food blog/vlog | Admins publish articles and video posts (YouTube/Vimeo embeds) with categories and related-food links. | Posts move draft → scheduled → published → archived; only admins publish; scheduled posts publish automatically; related foods link to catalog pages; embed URLs are validated against allowed hosts. | **Done** (Sprint 3; Medium-style UI in Sprint 4) |

### **Group B: Food safety, compliance and intake (Member B)**

| ID | Feature | What it does | Acceptance criteria | Status |
| :---- | :---- | :---- | :---- | :---- |
| F06 | Certification, licence and document verification | Checks licence and certification numbers against stored demo records. Manufacturers upload certificates, test reports and compliance documents with issuer and expiry; inspectors review them. | Status shows verified, expired, or unverified with date and source; document status moves pending → approved/rejected; rejection requires a reason; inspector overrides require a note; documents expiring within 30 days are flagged; verification component of the score updates. | **Done** (Sprint 1) |
| F07 | Batch, manufacturing date, and expiry checker | Consumers enter or scan a batch code and dates; the system checks expiry and flagged batches. | Results: valid, expired, recalled, suspicious, or cannot confirm; invalid dates rejected; checks saved to scan history. | **Done** (Sprint 2) |
| F08 | Food recall and safety alerts | Inspectors issue recalls or advisories for a food or batch with severity, reason, and affected dates; watchers are notified. | Food pages show an alert banner; watchers notified; closing a recall updates status while retaining audit history; a new recall triggers the retroactive intake scan in N2. | **Done** (Sprint 3; N2 scan hook ready) |
| F10 | Food safety analytics dashboard | Aggregates reports by status and category, frequently flagged foods/ingredients, average scores, recall counts, response time, and harmful-intake alert counts. | Figures match underlying records and can be filtered by date and category. | **Remaining** (Sprint 4) |
| N1 | Food intake log | Users log what they ate (catalog food or manual entry) with portion and time. Daily nutrient totals are compared with the user's targets. | Portions scale nutrition values; unknown nutrient values stay "unknown" and are never counted as zero; entries are editable and visible only to the owner. | **Remaining** (Sprint 4) |
| N2 | Harmful-intake detection | Flags logged foods that are or become harmful. Triggers: allergen conflict with the profile, a later recall (F08), an expired or flagged batch (F07), or a nutrient threshold exceeded for the day. | A new recall retroactively scans intake logs of the affected food/batch and notifies affected users with the cited reason; each alert records its trigger rule; alerts can be acknowledged; allergen and contamination alerts show a medical-help message. | **Remaining** (Sprint 4) |

### **Group C: Community and trust (Member C)**

| ID | Feature | What it does | Acceptance criteria | Status |
| :---- | :---- | :---- | :---- | :---- |
| F11 | Credibility-weighted food reviews | Consumers rate taste/quality, label accuracy, packaging condition, and purchase experience; weight depends on account age and verified batch/purchase evidence. | One review per user per food; documented formula; aggregates update on add, edit, or remove. Reviews do not substitute for lab tests. | **Done** (Sprint 1) |
| F12 | Moderation workflow | Reported reviews, community posts, and comments enter a queue where admins hide or restore them with a reason. | Hidden items excluded from aggregates and feeds; authors notified; actions logged. | **Done** (Sprint 3) |
| F13 | Complaint and suspected counterfeit reporting | Consumers report counterfeit, spoiled, contaminated, damaged, or mislabelled food with batch, purchase place, description, and photo evidence. | Evidence type and size validated; reports for the same food and batch can be linked; reporter receives a reference number. | **Done** (Sprint 1) |
| F14 | Report investigation and tracking | Inspectors assign, review, and resolve reports; reporters follow a status timeline. | Only valid transitions (submitted, under review, confirmed/rejected, resolved); changes timestamped; confirmed issues can trigger F08. | **Done** (Sprint 3) |
| F24 | Food-label OCR (AI/ML) | A consumer or manufacturer uploads a label photo; a Python service extracts ingredient and nutrition text. | Defined JSON API returns text and confidence; low confidence falls back to manual entry; users correct text before analysis. | **Done** (Sprint 4; photo OCR off by default via `OCR_ENABLED=false` pending approval) |
| N5 | Community portal (includes expert Q\&A) | A feed where users post food experiences with photos and tags linking to catalog foods, plus comments and reactions. A "question" post type replaces the old Q\&A feature; verified experts answer with a badge. | Posts are separate from the structured, score-affecting reviews in F11; only verified experts get the expert badge; unanswered questions enter a queue; asker can mark a question resolved; reported content goes to F12; answers are informational, not medical advice. | **Done** (Sprint 2) |

### **Group D: Personalisation and diet (Member D)**

| ID | Feature | What it does | Acceptance criteria | Status |
| :---- | :---- | :---- | :---- | :---- |
| F16 | Food preference and allergen profile | Users record allergies, dietary preferences, optional nutrition goals and body data (age, sex, height, weight, activity level); food pages show matching warnings. | Declared allergens trigger a prominent warning; profile visible only to owner; updates apply immediately; no allergen-free guarantee is implied. | **Done** (Sprint 1; hardened Sprint 4) |
| F17 | Better-fit food recommendations | For a low-scoring food or a search, recommends higher-scoring foods in the same category that match the profile. | Same category only; conflicting foods filtered or flagged; each recommendation explains its ranking. | **Done** (Sprint 2) |
| F18 | Nutrition and dietary compatibility checker | Compares nutrition per 100 g/ml and per serving against user targets (sugar, sodium, saturated fat, fibre, energy) and checks ingredients against dietary rules, flagging conflicts such as an inconsistent vegetarian tag. | Units and serving basis explicit; missing values marked unknown; each warning cites the recorded value or matched ingredient/rule; unknown ingredients are not treated as safe; results update when the label or profile changes. | **Done** (Sprint 2) |
| F20 | Watchlist, scan history, and change alerts | Users save foods, revisit previous checks, and get notifications for score changes, label changes, recalls, or certification expiry. Optional weekly digest setting. | Notifications fire on configured events; users can mute a food; history includes timestamp and result; if enabled, a weekly digest is generated and empty weeks send nothing. | **Done** (Sprint 3; cron scheduler Sprint 4) |
| N3 | Recovery diet plan | After a nutrient-based harmful-intake alert, generates a short corrective plan (1–3 days) from admin/nutrition-expert-approved templates. | Plan cites its template; allergic-reaction and recall-contamination alerts show a "seek medical help" message instead of a plan; plans respect the profile; a disclaimer is shown. | **Done** (Sprint 4; N2 event hook ready) |
| N4 | Overall diet plan generator | Builds a weekly plan from goal, body data, allergens, and dietary rules using the Mifflin-St Jeor equation and an activity multiplier, picks real catalog foods, allows swaps, and tracks adherence against the intake log. | Formula and macro split documented and shown to the user; plans never include foods that conflict with the profile; swaps keep daily targets within a stated tolerance; adherence percentage computed from N1. | **Done** (Sprint 3; template UI Sprint 4; N1 adherence hook ready) |

**Diet calculation (N4).** BMR \= 10 × weight(kg) \+ 6.25 × height(cm) − 5 × age \+ s, where s \= \+5 or −161 according to the user's selected option. Daily energy target \= BMR × activity factor (1.2 sedentary to 1.9 very active), adjusted by the goal (for example −500 kcal for weight loss, \+300 kcal for gain), with a safe floor. Underage users and extreme goals show a "consult a professional" message and no plan.

## **Technology stack and justification**

NestJS with server-rendered Handlebars views and PostgreSQL keeps the architecture visibly MVC and avoids MERN.

| Item | Choice | Reason |
| :---- | :---- | :---- |
| Languages | TypeScript on Node.js; Python only for OCR | Typed models and DTOs; Python isolated to the AI/ML component. |
| Framework | NestJS (pin stable version at setup) | Modules, DI, controllers, guards, and validation make separation of concerns clear. |
| Views | Handlebars, Tailwind CSS, light vanilla JavaScript | Server-rendered views; privacy-friendly video embeds for N6. |
| Database | PostgreSQL with TypeORM | Relational records and transactions suit foods, intake, plans, and reports. |
| Authentication | Passport local, server sessions, bcrypt, role guards | Role-based access. |
| Validation | class-validator, class-transformer | DTO validation at controller boundaries. |
| Scheduling and email | @nestjs/schedule, Nodemailer | Expiry checks, scheduled blog posts, alerts, optional digest. |
| Uploads | Multer with type and size limits | Label photos, evidence, documents, post images. |
| Testing | Jest, Supertest | Scoring, retroactive intake scan, diet formula, permissions, workflows. |
| AI/ML | Python with Tesseract behind a JSON API | Label text extraction; user confirms results. |
| Version control | GitHub, feature branches, pull requests | Traceable collaboration. |

## **MVC architecture and folder structure**

Each feature area owns its Controllers, Models, Services, and Views, implemented as a NestJS module. Because every user interacts with a rendered interface before initiating any server action, the request lifecycle starts at a **Mock Viewport** in the browser (where the user views forms, links, and controls) before dispatching an **HTTPS Request** to the Controller, and the **View Layer** renders the **Rendered HTML Response** back into that viewport:

```mermaid
flowchart TD
    subgraph Client ["Browser / Client"]
        User(["User / Stakeholder"])
        VP["Mock Viewport<br/>Rendered UI · Forms · Action Controls"]
        Req["HTTPS Request"]
        Res["Rendered HTML Response"]
    end

    subgraph Area_Module ["Area Module (e.g. food-catalog.module.ts)"]
        subgraph Controller_Layer ["Controller Layer — thin"]
            Ctrl["Area Controller<br/>Route mapping · DTO validation<br/>Guards / RBAC · Service call<br/>ViewModel or redirect"]
        end

        subgraph Service_Layer ["Model Layer — Domain Services (thick)"]
            Svc["Domain Service<br/>Business rules · Algorithms<br/>Transactions · Events<br/>TypeORM repository calls"]
        end

        subgraph Model_Layer ["Model Layer — Entities & DTOs"]
            Model["TypeORM Entities<br/>class-validator DTOs<br/>Schema constraints"]
        end

        subgraph View_Layer ["View Layer"]
            View["Handlebars .hbs templates<br/>Semantic HTML · Tailwind CSS<br/>Registered HBS helpers only"]
        end
    end

    OCR["Python FastAPI<br/>OCR Service<br/>(F24 only)"]
    DB[("PostgreSQL")]

    User -->|"Interacts with view"| VP
    VP -->|"Dispatches action"| Req
    Req --> Ctrl
    Ctrl -->|"Validated DTO"| Svc
    Svc <--> Model
    Model <--> DB
    Svc -.->|"image / JSON"| OCR
    Svc -->|"Domain data"| Ctrl
    Ctrl -->|"ViewModel"| View
    View --> Res
    Res -->|"Displays updated UI"| VP
```

truelabel-food/  
├─ src/  
│  ├─ main.ts, app.module.ts  
│  ├─ config/                  \# environment, database, mail  
│  ├─ common/                  \# guards, pipes, filters, decorators  
│  ├─ areas/  
│  │  ├─ identity/             \# accounts, sessions, roles  
│  │  ├─ food-catalog/         \# catalog, discovery, scoring, comparison, versions  
│  │  ├─ content/              \# blog/vlog posts, categories (N6)  
│  │  ├─ food-safety/          \# certification, documents, batches, recalls, intake alerts  
│  │  ├─ community/            \# reviews, reports, investigations, portal, moderation  
│  │  ├─ personal-food/        \# profile, recommendations, checker, watchlist  
│  │  ├─ diet/                 \# intake log, recovery plans, diet plans  
│  │  └─ admin/                \# food rules, diet templates, analytics  
│  └─ shared/views/            \# layouts and partials  
├─ ocr-service/                \# Python food-label OCR service  
├─ public/                     \# CSS, scripts, images  
└─ test/                       \# end-to-end tests

| Layer | NestJS / Client artifacts | Responsibility |
| :---- | :---- | :---- |
| Mock Viewport (Client UI) | Rendered browser view (HTML, forms, links, interactive controls) | Entry point of every user action; captures user input and dispatches HTTPS requests to controllers, then displays the rendered HTML response. |
| Model | Entities, DTOs, domain services (scoring, rule evaluation, harmful-intake scan, diet calculation, status workflows) | Owns data and business rules; unaware of HTTP or templates. |
| View | Handlebars templates and partials | Renders the server-side HTML response from controller ViewModels without business decisions. |
| Controller | Controllers, guards, pipes | Receives HTTPS requests from the viewport, validates input, calls services, chooses a view or redirect. |

**Request trace for the viva (recall to intake alert).** An inspector interacts with the rendered food-safety viewport (UI form) to submit a recall, dispatching an HTTPS request to the food-safety controller. The recall service saves the FoodAlert, emits an event, and the intake-detection service queries IntakeLog entries matching the food or batch, creates HarmfulIntakeAlert records citing the recall, and creates notifications. The controller only validates input and redirects back to the updated view in the viewport; logic stays in services.

## **Database and entity overview**

Approximately 32 entities. The final ERD will define keys, constraints, and cardinalities.

| Area | Entity | Key fields and relations |
| :---- | :---- | :---- |
| Identity | User | role, email, password hash, credibility fields |
| Personal food | FoodPreferenceProfile | allergens, dietary preferences, nutrition goals, body data; one per user |
| Catalog | Manufacturer | name, licence number |
| Catalog | FoodProduct | brand, category, barcode, status; belongs to manufacturer |
| Catalog | FoodProductVersion | ingredient text, label, version number |
| Catalog | Ingredient | name, additive/allergen tags, rule status, source |
| Catalog | NutritionFact | nutrient, amount, unit, serving basis; belongs to version |
| Catalog | FoodScoreSnapshot | component values, total, timestamp; belongs to version |
| Safety | FoodBatch | batch code, dates, flagged status |
| Safety | Certification | number, issuer, expiry, status |
| Safety | FoodSafetyDocument | file, type, expiry, review status, rejection reason |
| Safety | FoodAlert | severity, message, open/closed; links to products and batches |
| Diet | IntakeLog | user, food or manual entry, portion, eaten-at |
| Diet | HarmfulIntakeAlert | intake log, trigger type, source rule/alert, acknowledged state |
| Diet | DietTemplate | recovery or plan template, target condition, approver, active status |
| Diet | DietPlan | user, type (recovery/overall), goal, calorie/macro targets, date range, template link |
| Diet | DietPlanItem | plan, day, meal slot, food, portion, swap state |
| Community | FoodReview | ratings, credibility weight, visibility |
| Community | FoodReport | food, batch, purchase place, type, status; reporter and inspector |
| Community | ReportEvidence / ReportStatusLog | files and timestamped transitions |
| Community | CommunityPost | author, type (experience/question), body, images, linked foods, visibility |
| Community | PostComment | post, author, body, expert-answer flag, visibility |
| Community | PostReaction | post or comment, user, reaction type |
| Community | ModerationAction | target (review/post/comment), admin, action, reason |
| Content | BlogPost | title, body, type (article/video), embed URL, status, publish date, author admin |
| Content | BlogCategory | name; links to posts and related foods |
| Personal food | WatchlistItem / FoodScanHistory | user-food links, timestamps, results |
| Personal food | Notification | user, type, read state, link |
| Admin | FoodRule | ingredient/allergen/nutrition rule, severity, source, active status |

## **External APIs, packages, datasets, and AI component**

The team implements scoring, verification logic, state machines, the intake scan, and the diet calculation. External sources supply seed data or infrastructure only.

| Item | Purpose | Status |
| :---- | :---- | :---- |
| Open Food Facts | Seed foods, barcodes, ingredients, nutrition | Public data; follow current licence and attribution. |
| Team-compiled rules | Rule base for F03, F16, F18 | Each rule records its source; reviewed before use. |
| Team-compiled diet templates | Templates for N3 and N4 food choices | Sourced from public dietary guidance, reviewed by a nutrition expert or faculty-approved source. |
| Seeded manufacturer/certification records | Demo data for F06 | Demo only; clearly labelled. |
| YouTube/Vimeo embeds | Video posts in N6 | Embed only, no hosted uploads; confirm acceptability with faculty. |
| NestJS ecosystem packages | Infrastructure | Document exact versions at submission. |
| Browser barcode-scanning library | Barcode input | Input method only; confirm with faculty. |
| Python with Tesseract (pytesseract) | F24 OCR | Confirm AI/ML exception eligibility. |

**OCR data flow.** The browser uploads a label image to NestJS, which forwards it to the Python service. The service returns text and confidence as JSON. NestJS shows the text for correction, then normalises confirmed data for analysis. The Python service performs no scoring and keeps no images beyond processing.

## **Non-functional requirements**

* Security: bcrypt, role guards, CSRF protection, validated DTOs, upload limits, allowed-host validation for video embeds, sanitised post and blog HTML.  
* Privacy: preference profiles, body data, intake logs, and diet plans are visible only to their owners and never exposed in public posts, reviews, or reports.  
* Usability: responsive design suitable for checking a label in a shop.  
* Reliability: manual entry fallback when OCR is unavailable or uncertain.  
* Maintainability: one module per area, thin controllers, logic in services, documented rule base and diet formula.  
* Responsible presentation: scores, warnings, and diet plans are informational and not medical advice or a safety guarantee. Missing or unverified data is labelled. People with severe allergies or medical conditions should consult professionals. Allergic-reaction and contamination alerts always direct users to medical help rather than a diet plan.

## **Team responsibilities**

Each member owns six features end to end (model, controller, view, tests) and reviews at least one pull request per week.

| Member | Area | Features | Delivery status |
| :---- | :---- | :---- | :---- |
| Member A | Catalog, scoring, and content | F01, F03, F04, F05, F21, N6 | **6/6 Done** |
| Member B | Safety and intake | F06, F07, F08, F10, N1, N2 | **3/6 Done** (F06, F07, F08); **Remaining:** F10, N1, N2 |
| Member C | Community and label OCR | F11, F12, F13, F14, F24, N5 | **6/6 Done** (F24 photo OCR gated by `OCR_ENABLED=false`) |
| Member D | Personalisation and diet | F16, F17, F18, F20, N3, N4 | **6/6 Done** (N4/N3 hooks ready for Member B's N1/N2) |

Shared work: identity, role guards, base layout, database conventions, and project skeleton are built together in Sprint 1\.

## **Sprint plan**

Four one-week sprints, Saturday to Friday, each ending with an attainment report.

| Sprint | Status | Measurable goal | Features & actuals |
| :---- | :---- | :---- | :---- |
| 1 | **Done** | SRS approved; repository live; NestJS MVC skeleton, migrations, login and role guards working; food records created, searched, viewed. | **Done:** F01 (A); F06 data model, licences & documents (B); F11, F13 (C); F16 profile (D) |
| 2 | **Done** | Explainable score on food detail page; batch & expiry checker; community portal live; compatibility checker and better-fit recommendations working. | **Done:** F03, F04 (A); F07 (B); N5 (C); F17, F18 (D) |
| 3 | **Done** | Same-category comparison, label versions, and blog/vlog live; recalls notify watchers; moderation and report investigation live; watchlist alerts and weekly diet planner working. | **Done:** F05, F21, N6 (A); F08 (B); F12, F14 (C); F20, N4 (D) |
| 4 | **In Progress** | Recovery plans, Admin/Inspector diet templates, scheduled F20 cron jobs, label OCR, and remaining safety/intake analytics integrated; full E2E verification, documentation, demo video, and AI-use statement completed. | **Done:** N3 + Admin/Inspector `DietTemplate` UI + F20 cron scheduler + PostgreSQL migration CLI (D); F24 isolated FastAPI/Tesseract OCR + manual fallback & read-only F03 analysis (C); Medium-style Journal UI for N6 (A).<br/>**Remaining:** F10, N1, N2 (B); final integration hookup (N1→N4 adherence, N2→N3 auto-trigger, F08→N2 scan), final demo video & AI-use statement (all) |

> **Attainment & re-plan note (as of 2026-12-31, release `v4.1.0`):** **21 of 24 features** are implemented, tested, and merged to `main` (`88` Jest unit test suites / `734` unit tests, `11` E2E suites, and `56` Python OCR pytest tests). N5, F17, and F18 were completed early in Sprint 2; F11 and F13 were completed in Sprint 1; F20, F21, and N6 were delivered in Sprint 3; F24 and N3 were delivered in Sprint 4. Member A (`6/6`), Member C (`6/6`), and Member D (`6/6` on Member D's side) have completed all assigned features. The remaining 3 features — **F10**, **N1**, and **N2** (Member B) — are scheduled to close out Sprint 4 alongside wiring the ready `reconcileAdherenceWithIntakeLogs()` (N1→N4) and `truelabel.intake.harmful_alert` (N2→N3) hooks. F24 photo extraction remains `OCR_ENABLED=false` by default pending faculty approval of the Python/Tesseract exception and private OCR service deployment (manual label entry is active).

Before all inputs exist, the score uses clearly labelled provisional values for verification, recall, or community components, replaced by stored records as features complete. Provisional values are never presented as verified facts.

## **Risks, faculty questions, and AI-use statement**

**Questions for the section faculty before Sprint 1**

1. The outline allows JavaScript frameworks if MVC is clear but bans MERN. We propose NestJS, PostgreSQL, and Handlebars with no MongoDB and no React. Is this acceptable, and should we use Express or Fastify?  
2. Does the Python OCR service qualify as the AI/ML exception, and is Tesseract acceptable under the package rules? If not, F24 can be removed or replaced.  
3. Are related workflows (F13/F14, F08/N2) counted separately? The buffer features (F21, F24, N3, N6) protect the total if features are merged.  
4. Are seeded manufacturer and certification records acceptable for demonstration if labelled as demo data?  
5. Is Open Food Facts acceptable as the initial catalog source under its licence and attribution terms?  
6. Is embedding YouTube/Vimeo videos in the blog acceptable instead of hosting uploads?  
7. Are rule-based diet plans acceptable, provided templates are sourced, disclaimers are shown, and allergic-reaction cases direct users to medical help?

**Risks**

| Risk | Mitigation |
| :---- | :---- |
| Scope too large for four weeks | Build the core packaged-food workflow first; keep F21, F24, N3, N6 modular. |
| Diet advice read as medical advice | Rule-based, sourced templates reviewed by an expert; visible disclaimer; medical-help message for allergic reactions and contamination; no plans for minors or extreme goals. |
| Retroactive intake scan is slow or noisy | Index intake logs by food and batch; run the scan as a background job; each alert cites its trigger. |
| Community content is low quality or unsafe | Moderation queue (F12), report buttons, expert badge, rate limits, separation from score-affecting reviews. |
| Food-rule and diet-template data quality | Record source and review status; make both editable by admins without code changes. |
| Score depends on later features | Labelled provisional values replaced as records become available. |
| Users read the score as a safety guarantee | Component explanations, data freshness, unknown states, and a disclaimer. |
| OCR misreads allergens | Show confidence, require confirmation, allow manual correction. |
| One member's area blocks others | Shared foundations in Sprint 1; cross-area pull request reviews. |

**AI-use statement (complete truthfully at submission)**

AI tools used: \[list tools actually used\]. Purpose: \[for example, concept explanation, debugging suggestions, or test-case ideas\]. Parts of the project materially influenced by AI: \[list\]. Confirmation: \[state that the submitted work was reviewed, tested, and understood by all team members, if true\].

