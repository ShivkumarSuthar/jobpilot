"""Tech skills dictionary: one canonical name per skill, with the ways job posts and resumes write it.

Used by the resume market score (agent/market.py) to read which skills real job posts ask for and which a
resume shows. Matching is whole-word and case-insensitive; ambiguous words are only matched in unambiguous
forms ("golang", not "go"; "express.js", not "express"). Stacks such as MERN expand into their skills.
"""
from __future__ import annotations

import re

# canonical -> (category, [aliases]). The canonical name itself is always an alias.
SKILLS: dict[str, tuple[str, list[str]]] = {
    # languages
    "JavaScript": ("language", ["javascript", "js", "es6", "ecmascript"]),
    "TypeScript": ("language", ["typescript", "ts"]),
    "Python": ("language", ["python", "python3"]),
    "Java": ("language", ["java", "java 8", "java 11", "java 17", "core java"]),
    "Kotlin": ("language", ["kotlin"]),
    "Swift": ("language", ["swift", "swiftui"]),
    "Objective-C": ("language", ["objective-c", "objective c"]),
    "Go": ("language", ["golang", "go lang", "go (golang)"]),
    "Rust": ("language", ["rust"]),
    "C++": ("language", ["c++", "cpp"]),
    "C#": ("language", ["c#", "c sharp", "csharp"]),
    "PHP": ("language", ["php"]),
    "Ruby": ("language", ["ruby"]),
    "Scala": ("language", ["scala"]),
    "Dart": ("language", ["dart"]),
    "R": ("language", ["r programming", "r language", "rstudio"]),
    "SQL": ("language", ["sql", "t-sql", "pl/sql", "plsql"]),
    "Bash": ("language", ["bash", "shell scripting", "shell script"]),
    "Solidity": ("language", ["solidity"]),
    # frontend
    "React": ("frontend", ["react", "reactjs", "react.js", "react js"]),
    "Next.js": ("frontend", ["next.js", "nextjs", "next js"]),
    "Angular": ("frontend", ["angular", "angularjs", "angular.js"]),
    "Vue": ("frontend", ["vue", "vuejs", "vue.js", "vue js"]),
    "Nuxt": ("frontend", ["nuxt", "nuxt.js", "nuxtjs"]),
    "Svelte": ("frontend", ["svelte", "sveltekit"]),
    "Redux": ("frontend", ["redux", "redux toolkit", "rtk"]),
    "Zustand": ("frontend", ["zustand"]),
    "React Query": ("frontend", ["react query", "tanstack query", "react-query"]),
    "HTML": ("frontend", ["html", "html5"]),
    "CSS": ("frontend", ["css", "css3"]),
    "Sass": ("frontend", ["sass", "scss"]),
    "Tailwind CSS": ("frontend", ["tailwind", "tailwindcss", "tailwind css"]),
    "Bootstrap": ("frontend", ["bootstrap"]),
    "Material UI": ("frontend", ["material ui", "material-ui", "mui"]),
    "jQuery": ("frontend", ["jquery"]),
    "Webpack": ("frontend", ["webpack"]),
    "Vite": ("frontend", ["vite", "vitejs"]),
    "Storybook": ("frontend", ["storybook"]),
    "Micro-frontends": ("frontend", ["micro-frontends", "micro frontends", "microfrontends", "module federation"]),
    "Web performance": ("frontend", ["web vitals", "core web vitals", "lighthouse", "web performance"]),
    "Accessibility": ("frontend", ["accessibility", "a11y", "wcag"]),
    "Three.js": ("frontend", ["three.js", "threejs", "webgl"]),
    "D3.js": ("frontend", ["d3.js", "d3js"]),
    "Electron": ("frontend", ["electron", "electronjs"]),
    # mobile
    "React Native": ("mobile", ["react native", "react-native", "reactnative"]),
    "Flutter": ("mobile", ["flutter"]),
    "Android": ("mobile", ["android", "android sdk", "jetpack compose"]),
    "iOS": ("mobile", ["ios", "xcode", "uikit"]),
    "Expo": ("mobile", ["expo"]),
    # backend
    "Node.js": ("backend", ["node.js", "nodejs", "node js", "node"]),
    "Express.js": ("backend", ["express.js", "expressjs", "express js", "express framework"]),
    "NestJS": ("backend", ["nestjs", "nest.js", "nest js"]),
    "Django": ("backend", ["django", "django rest framework", "drf"]),
    "Flask": ("backend", ["flask"]),
    "FastAPI": ("backend", ["fastapi", "fast api"]),
    "Spring Boot": ("backend", ["spring boot", "springboot", "spring framework", "spring mvc", "spring"]),
    "Hibernate": ("backend", ["hibernate", "jpa"]),
    ".NET": ("backend", [".net", "dotnet", "asp.net", ".net core", "asp.net core"]),
    "Laravel": ("backend", ["laravel"]),
    "Ruby on Rails": ("backend", ["ruby on rails", "rails", "ror"]),
    "GraphQL": ("backend", ["graphql", "apollo"]),
    "REST APIs": ("backend", ["rest", "rest api", "rest apis", "restful", "restful apis"]),
    "gRPC": ("backend", ["grpc", "protobuf", "protocol buffers"]),
    "WebSockets": ("backend", ["websocket", "websockets", "socket.io"]),
    "Microservices": ("backend", ["microservices", "micro-services", "microservice architecture"]),
    "Serverless": ("backend", ["serverless", "aws lambda", "lambda functions", "cloud functions"]),
    "System design": ("backend", ["system design", "distributed systems", "high level design", "low level design", "hld", "lld"]),
    "Kafka": ("backend", ["kafka", "apache kafka"]),
    "RabbitMQ": ("backend", ["rabbitmq"]),
    "Message queues": ("backend", ["message queue", "message queues", "sqs", "pub/sub", "pubsub"]),
    "OAuth / JWT": ("backend", ["oauth", "oauth2", "jwt", "openid connect", "oidc"]),
    # data stores
    "MongoDB": ("database", ["mongodb", "mongo", "mongoose"]),
    "PostgreSQL": ("database", ["postgresql", "postgres", "psql"]),
    "MySQL": ("database", ["mysql", "mariadb"]),
    "SQL Server": ("database", ["sql server", "mssql"]),
    "Oracle DB": ("database", ["oracle database", "oracle db", "oracle sql"]),
    "SQLite": ("database", ["sqlite"]),
    "Redis": ("database", ["redis"]),
    "Elasticsearch": ("database", ["elasticsearch", "elastic search", "opensearch"]),
    "DynamoDB": ("database", ["dynamodb"]),
    "Cassandra": ("database", ["cassandra"]),
    "Firebase": ("database", ["firebase", "firestore"]),
    "Supabase": ("database", ["supabase"]),
    "Prisma": ("database", ["prisma"]),
    "Snowflake": ("database", ["snowflake"]),
    "BigQuery": ("database", ["bigquery"]),
    # cloud / devops
    "AWS": ("cloud", ["aws", "amazon web services", "ec2", "s3"]),
    "Azure": ("cloud", ["azure", "microsoft azure"]),
    "GCP": ("cloud", ["gcp", "google cloud", "google cloud platform"]),
    "Vercel": ("cloud", ["vercel"]),
    "Docker": ("devops", ["docker", "containerization", "containers"]),
    "Kubernetes": ("devops", ["kubernetes", "k8s", "eks", "gke", "aks"]),
    "Terraform": ("devops", ["terraform", "infrastructure as code", "iac"]),
    "Ansible": ("devops", ["ansible"]),
    "CI/CD": ("devops", ["ci/cd", "ci cd", "cicd", "continuous integration", "continuous delivery", "continuous deployment"]),
    "GitHub Actions": ("devops", ["github actions"]),
    "Jenkins": ("devops", ["jenkins"]),
    "Linux": ("devops", ["linux", "unix"]),
    "Nginx": ("devops", ["nginx"]),
    "Monitoring": ("devops", ["prometheus", "grafana", "datadog", "new relic", "observability", "splunk"]),
    "Git": ("tools", ["git", "github", "gitlab", "bitbucket", "version control"]),
    "Jira": ("tools", ["jira"]),
    "Figma": ("tools", ["figma"]),
    "Postman": ("tools", ["postman"]),
    # testing / quality
    "Unit testing": ("testing", ["unit testing", "unit tests", "test-driven", "tdd"]),
    "Jest": ("testing", ["jest"]),
    "React Testing Library": ("testing", ["react testing library", "testing library", "rtl"]),
    "Cypress": ("testing", ["cypress"]),
    "Playwright": ("testing", ["playwright"]),
    "Selenium": ("testing", ["selenium", "webdriver"]),
    "Pytest": ("testing", ["pytest"]),
    "JUnit": ("testing", ["junit", "mockito"]),
    "Mocha": ("testing", ["mocha", "chai"]),
    # data / AI
    "Machine learning": ("data", ["machine learning", "ml models", "scikit-learn", "sklearn"]),
    "Deep learning": ("data", ["deep learning", "neural networks"]),
    "PyTorch": ("data", ["pytorch"]),
    "TensorFlow": ("data", ["tensorflow", "keras"]),
    "LLMs / GenAI": ("data", ["llm", "llms", "large language models", "generative ai", "genai", "gen ai", "openai", "langchain", "rag", "prompt engineering"]),
    "NLP": ("data", ["nlp", "natural language processing"]),
    "Computer vision": ("data", ["computer vision", "opencv"]),
    "Pandas": ("data", ["pandas", "numpy"]),
    "Spark": ("data", ["spark", "pyspark", "apache spark", "databricks"]),
    "Airflow": ("data", ["airflow", "apache airflow"]),
    "ETL": ("data", ["etl", "elt", "data pipelines", "data pipeline"]),
    "Power BI": ("data", ["power bi", "powerbi"]),
    "Tableau": ("data", ["tableau"]),
    "Excel": ("data", ["excel", "advanced excel"]),
    "Statistics": ("data", ["statistics", "statistical analysis", "a/b testing"]),
    # practices
    "Agile": ("practice", ["agile", "scrum", "kanban"]),
    "Design patterns": ("practice", ["design patterns", "solid principles", "clean architecture", "oop", "object oriented"]),
    "Data structures & algorithms": ("practice", ["data structures", "algorithms", "dsa"]),
    "Security": ("practice", ["owasp", "application security", "secure coding", "penetration testing"]),
    "SEO": ("practice", ["seo", "search engine optimization"]),
}

# Shorthand stacks: "MERN developer" means these skills.
STACK_ALIASES = {
    "mern": ["MongoDB", "Express.js", "React", "Node.js"],
    "mean": ["MongoDB", "Express.js", "Angular", "Node.js"],
    "mevn": ["MongoDB", "Express.js", "Vue", "Node.js"],
    "pern": ["PostgreSQL", "Express.js", "React", "Node.js"],
    "lamp": ["Linux", "PHP", "MySQL"],
    "t3 stack": ["Next.js", "TypeScript", "Prisma", "Tailwind CSS"],
}

# Too ambiguous in plain English unless the text is clearly technical about them.
_NEEDS_CONTEXT = {"js": "javascript|node|react", "ts": "typescript|angular|react", "node": "javascript|express|npm|backend|react",
                  "spring": "java|boot|hibernate", "rest": "api|http|json", "rails": "ruby", "express framework": "node",
                  "containers": "docker|kubernetes", "monitoring": "grafana|prometheus|devops|sre|datadog",
                  "rtl": "react|jest", "expo": "react native|mobile", "ios": "app|mobile|swift", "android": "app|mobile|kotlin|java",
                  "agile": "scrum|sprint|team", "excel": "data|report|analysis", "statistics": "data|analysis|model",
                  "apollo": "graphql", "jpa": "java|hibernate|spring", "s3": "aws|bucket|storage", "ec2": "aws",
                  "drf": "django", "ror": "ruby|rails", "mui": "react|material", "lighthouse": "performance|web",
                  "rag": "llm|retrieval|embedding", "oop": "programming|java|python|class", "hld": "design|system",
                  "lld": "design|system", "iac": "terraform|cloud|infrastructure", "dsa": "algorithm|data structure|coding",
                  "go (golang)": "", "electron": "desktop|app|javascript", "vite": "javascript|react|vue|build",
                  "rust": "cargo|systems programming|memory safety|tokio", "swift": "ios|xcode|apple",
                  "dart": "flutter", "spark": "data|hadoop|scala|etl", "linux": "server|shell|bash|unix|devops|kernel",
                  "android": "app|mobile|kotlin|java", "ios": "app|mobile|swift"}

# Canonical names that are ordinary words: only their listed aliases count ("golang", not "go").
_PLAIN_WORD_NAMES = {"go", "r", "security", "statistics", "monitoring", "accessibility", "agile", "excel", "linux",
                     "expo", "electron", "android", "ios", "spark", "rust", "swift", "dart"}

_ALIAS_TO: dict[str, str] = {}
for _canon, (_cat, _aliases) in SKILLS.items():
    names = set(_aliases)
    if _canon.lower() not in _PLAIN_WORD_NAMES:
        names.add(_canon.lower())
    for _a in names:
        _ALIAS_TO[_a] = _canon
# Longest first so "react native" wins over "react", "spring boot" over "spring".
_ALTS = sorted(_ALIAS_TO, key=len, reverse=True)
_RX = re.compile(r"(?<![a-z0-9+#.])(" + "|".join(re.escape(a) for a in _ALTS) + r")(?![a-z0-9+#]|\.[a-z])", re.I)
_STACK_RX = re.compile(r"\b(" + "|".join(re.escape(s) for s in STACK_ALIASES) + r")\b", re.I)


def category(skill: str) -> str:
    return SKILLS.get(skill, ("other", []))[0]


def extract(text: str) -> set[str]:
    """Canonical skills mentioned in a text."""
    low = (text or "").lower()
    found: set[str] = set()
    for m in _RX.finditer(low):
        alias = m.group(1).lower()
        ctx = _NEEDS_CONTEXT.get(alias)
        if ctx and not re.search(ctx, low):
            continue
        found.add(_ALIAS_TO[alias])
    for m in _STACK_RX.finditer(low):
        found.update(STACK_ALIASES[m.group(1).lower()])
    return found


# ------------------------------------------------------------------ years of experience
_NUM = r"(\d{1,2}(?:\.\d)?)"
_YRS = r"\s*\+?\s*(?:years?|yrs?)"
_RANGE = re.compile(_NUM + r"\s*\+?\s*(?:-|–|—|to)\s*" + _NUM + _YRS)
_MIN = re.compile(r"(?:minimum|min\.?|at least|atleast|over|more than)\s*(?:of\s*)?" + _NUM + _YRS)
_PLUS = re.compile(_NUM + r"\s*\+\s*(?:years?|yrs?)")
_PLAIN = re.compile(_NUM + _YRS + r"\s*(?:of\s*)?(?:relevant\s*|professional\s*|hands[- ]on\s*|industry\s*|work\s*|total\s*)?(?:experience|exp)\b")


def job_experience(title: str, description: str) -> tuple[float, float] | None:
    """(min, max) years a job asks for, from explicit wording first, then the title. None if unknown."""
    text = (description or "")[:6000].lower()
    for rx, kind in ((_RANGE, "range"), (_MIN, "min"), (_PLUS, "min"), (_PLAIN, "plain")):
        for m in rx.finditer(text):
            a = float(m.group(1))
            if kind == "range":
                b = float(m.group(2))
                if 0 <= a <= b <= 25 and b - a <= 10:
                    return a, b
            elif 0 <= a <= 20:
                return (a, a + 4) if kind == "min" else (max(0.0, a - 1), a + 2)
    t = (title or "").lower()
    if re.search(r"\b(intern|internship|fresher|trainee|graduate|entry[- ]level)\b", t):
        return 0, 1
    if re.search(r"\b(junior|jr\.?|associate)\b", t):
        return 0, 3
    if re.search(r"\b(principal|staff|architect|head of|director|vp)\b", t):
        return 8, 15
    if re.search(r"\b(lead|manager)\b", t):
        return 6, 12
    if re.search(r"\b(senior|sr\.?)\b", t):
        return 4, 9
    return None


_MONTHS = {m: i for i, m in enumerate(["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"], 1)}
_DATE = r"(?:(jan|feb|mar|apr|may|jun|jul|aug|sep|sept|oct|nov|dec)[a-z]*\.?\s*[,']?\s*)?((?:19|20)\d\d)"
_SPAN = re.compile(_DATE + r"\s*(?:-|–|—|to|till|until)\s*(?:(present|current|now|today|ongoing|date)|" + _DATE + r")", re.I)
_EDU = re.compile(r"b\.?\s?tech|m\.?\s?tech|b\.?e\b|bachelor|master|university|college|school|institute|degree|"
                  r"b\.?sc|m\.?sc|mba|bca|mca|class (x|xii|10|12)|cgpa|gpa|education", re.I)


def resume_years(resume: str, today: tuple[int, int] = (0, 0)) -> float | None:
    """Total work experience from date ranges in the resume ("Jan 2021 - Present"), overlaps merged.
    Lines about education are skipped. None if no work dates are found."""
    import datetime as _dt

    now = _dt.date.today()
    ty, tm = today if today != (0, 0) else (now.year, now.month)
    spans = []
    for line in (resume or "").splitlines():
        # Education and internships aren't counted as work experience (recruiters don't either).
        if _EDU.search(line) or re.search(r"\b(intern|internship|trainee|apprentice)\b", line, re.I):
            continue
        for m in _SPAN.finditer(line):
            sm = _MONTHS.get((m.group(1) or "jan")[:3].lower(), 1)
            sy = int(m.group(2))
            if m.group(3):
                ey, em = ty, tm
            else:
                ey, em = int(m.group(5)), _MONTHS.get((m.group(4) or "dec")[:3].lower(), 12)
            start, end = sy * 12 + sm, ey * 12 + em
            if 0 < end - start <= 12 * 40 and sy >= 1980:
                spans.append((start, end))
    if not spans:
        return None
    spans.sort()
    total, cur_s, cur_e = 0, *spans[0]
    for s, e in spans[1:]:
        if s <= cur_e:
            cur_e = max(cur_e, e)
        else:
            total += cur_e - cur_s
            cur_s, cur_e = s, e
    total += cur_e - cur_s
    return round(total / 12, 1)
