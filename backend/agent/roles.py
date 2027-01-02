"""Job titles: which ones a person's skills fit, how employers write them, and how few searches cover them (free, no AI).

One job has many names ("Frontend Developer", "UI Engineer", "React.js Developer"). Three things come from the one table
below, so they never disagree:
  suggest()       the roles filled in for a new user from the resume and skills (they can remove any)
  title_words()   the words a job's title may carry to count as one of those roles (the free filter)
  search_terms()  the fewest searches that find them. Spellings of one job share ONE search for all users, so ten
                  roles don't mean ten times the requests to job sites with a limit.

A new kind of work = one more Area. Titles are kept to what the skills show: never a level ("Senior"), never a stack the
person doesn't name.
"""
from __future__ import annotations

import re
from collections import Counter
from dataclasses import dataclass, field
from functools import lru_cache

from . import skills as S

MAX_ROLES = 8      # filled in by itself; more chips are offered
MIN_SIGNALS = 3    # different words of an area before we call it the person's work (a title in the resume is enough alone)


@dataclass(frozen=True)
class Title:
    name: str
    words: tuple[str, ...]              # how job titles write it (lowercase)
    search: str                         # what we ask the job sites for
    need: tuple[tuple[str, ...], ...] = ()   # skills it takes: one of each group; empty = everybody in the area


@dataclass(frozen=True)
class Area:
    key: str
    titles: tuple[Title, ...]
    signals: tuple[str, ...] = ()       # words of this work in a resume (besides the skills dictionary)
    cats: tuple[str, ...] = ()          # skill categories of agent/skills.py that count for it
    software: bool = False              # "Software Engineer" posts may fit too; the skills check decides
    near: tuple[str, ...] = field(default=())   # areas whose titles are offered after its own


def T(name: str, words: str, search: str = "", need: str = "") -> Title:
    """`words` and a `need` group are split by "|", groups by "&"."""
    return Title(name, tuple(w.strip() for w in words.split("|")), search or name.lower(),
                 tuple(tuple(x.strip() for x in g.split("|")) for g in need.split("&")) if need else ())


_FE = "frontend|front end|front-end|ui developer|ui engineer|web developer"
_BE = "backend|back end|back-end|api developer|server side"
_FS = "full stack|full-stack|fullstack"
_SE = T("Software Engineer", "software engineer|software developer|software development|sde|programmer|application developer")
_JSFRONT = "react|angular|vue|javascript|typescript"

AREAS: tuple[Area, ...] = (
    Area("full stack", software=True, near=("frontend", "backend"), titles=(
        T("Full Stack Developer", _FS),
        T("MERN Stack Developer", "mern", "full stack developer", "react & node.js|express.js"),
        T("MEAN Stack Developer", "mean stack", "full stack developer", "angular & node.js|express.js"),
        T("Java Full Stack Developer", "java full stack|java fullstack", "full stack developer", "java|spring boot & " + _JSFRONT),
        T("Python Full Stack Developer", "python full stack|python fullstack", "full stack developer", "python|django|flask|fastapi & react|angular|vue"),
        T(".NET Full Stack Developer", ".net full stack|dotnet full stack", "full stack developer", ".net|c# & " + _JSFRONT),
    )),
    Area("frontend", cats=("frontend",), software=True, titles=(
        T("Frontend Developer", _FE),
        T("React Developer", "react", "react developer", "react"),
        T("Next.js Developer", "next.js|nextjs|next js", "react developer", "next.js"),
        T("Angular Developer", "angular", "angular developer", "angular"),
        T("Vue.js Developer", "vue|vuejs|nuxt", "vue.js developer", "vue|nuxt"),
        T("UI Developer", "ui developer|ui engineer", "frontend developer"),
        T("JavaScript Developer", "javascript", "javascript developer", "javascript"),
        T("WordPress Developer", "wordpress", "", "wordpress"),
        T("Shopify Developer", "shopify", "", "shopify"),
    )),
    Area("backend", cats=("backend",), software=True, titles=(
        T("Backend Developer", _BE),
        T("Node.js Developer", "node.js|nodejs|node js|node developer|node engineer", "node.js developer", "node.js|express.js|nestjs"),
        T("Python Developer", "python|django", "python developer", "python|django|flask|fastapi"),
        T("Java Developer", "java|spring boot", "java developer", "java|spring boot|hibernate"),
        T(".NET Developer", ".net|asp.net|dotnet|c#", ".net developer", ".net|c#"),
        T("PHP Developer", "php", "php developer", "php|laravel"),
        T("Laravel Developer", "laravel", "php developer", "laravel"),
        T("Golang Developer", "golang|go developer|go engineer", "golang developer", "go"),
        T("Ruby on Rails Developer", "ruby|rails", "ruby on rails developer", "ruby|ruby on rails"),
        T("C++ Developer", "c++", "", "c++"),
    )),
    Area("mobile", cats=("mobile",), software=True, titles=(
        T("Mobile App Developer", "mobile developer|mobile engineer|mobile app|mobile application|app developer"),
        T("Flutter Developer", "flutter", "", "flutter|dart"),
        T("React Native Developer", "react native|react-native", "", "react native"),
        T("Android Developer", "android", "", "android & kotlin|java"),
        T("iOS Developer", "ios", "", "ios & swift|objective-c"),
    )),
    Area("data analyst", signals=("data analysis", "data analytics", "dashboards", "dax", "power query", "looker", "data visualization",
                                  "mis reporting", "business intelligence", "pivot tables"), titles=(
        T("Data Analyst", "data analyst|data analytics|analytics analyst"),
        T("Business Intelligence Analyst", "business intelligence|bi analyst|bi developer", "business intelligence"),
        T("Power BI Developer", "power bi|powerbi", "", "power bi"),
        T("Tableau Developer", "tableau", "", "tableau"),
        T("Reporting Analyst", "reporting analyst|mis analyst|mis executive", "mis executive"),
        T("Business Analyst", "business analyst"),
        T("SQL Developer", "sql developer", "", "sql"),
    )),
    Area("data science", signals=("data science", "feature engineering", "model training", "predictive modeling", "predictive modelling"), titles=(
        T("Data Scientist", "data scientist|data science"),
        T("Machine Learning Engineer", "machine learning|ml engineer|mlops"),
        T("AI Engineer", "ai engineer|ai developer|ai/ml|ai ml|artificial intelligence|applied scientist"),
        T("Generative AI Engineer", "generative ai|genai|gen ai|llm", "ai engineer", "llms / genai"),
        T("NLP Engineer", "nlp", "machine learning engineer", "nlp"),
        T("Computer Vision Engineer", "computer vision", "machine learning engineer", "computer vision"),
        T("Data Analyst", "data analyst|data analytics"),
    )),
    Area("data engineering", signals=("data warehouse", "data warehousing", "data lake", "hadoop", "hive", "dbt", "redshift", "data factory"), titles=(
        T("Data Engineer", "data engineer|data engineering"),
        T("ETL Developer", "etl", "etl developer"),
        T("Big Data Engineer", "big data|hadoop|spark", "big data engineer", "spark"),
        T("Snowflake Developer", "snowflake", "", "snowflake"),
        T("Azure Data Engineer", "azure data", "data engineer", "azure"),
        T("AWS Data Engineer", "aws data", "data engineer", "aws"),
        T("SQL Developer", "sql developer", "", "sql"),
    )),
    Area("devops", cats=("devops", "cloud"), titles=(
        T("DevOps Engineer", "devops|dev ops|devsecops"),
        T("Cloud Engineer", "cloud engineer|cloud developer|cloud operations", "cloud engineer"),
        T("Site Reliability Engineer", "site reliability|sre"),
        T("Platform Engineer", "platform engineer|infrastructure engineer", "platform engineer"),
        T("AWS DevOps Engineer", "aws", "devops engineer", "aws"),
        T("Azure DevOps Engineer", "azure devops|azure cloud", "devops engineer", "azure"),
        T("Linux Administrator", "linux admin|linux system|system administrator", "linux administrator", "linux"),
    )),
    Area("qa", signals=("manual testing", "test cases", "regression testing", "appium", "testng", "rest assured", "jmeter", "bug tracking",
                        "automation testing", "quality assurance", "test plans"), titles=(
        T("QA Engineer", "qa|quality assurance|quality engineer|test engineer|software test"),
        T("Automation Test Engineer", "automation test|test automation|automation engineer|automation qa|selenium", "automation test engineer",
          "selenium|playwright|cypress|appium|testng|automation testing"),
        T("SDET", "sdet|software development engineer in test"),
        T("Software Tester", "tester|testing", "software tester"),
        T("Manual Tester", "manual test", "software tester", "manual testing"),
    )),
    Area("it support", signals=("active directory", "helpdesk", "help desk", "desktop support", "ccna", "lan/wan", "office 365", "ticketing",
                                "troubleshooting", "routers", "firewall", "it support"), titles=(
        T("IT Support Engineer", "it support|technical support|desktop support|help desk|helpdesk|service desk"),
        T("System Administrator", "system administrator|system admin|systems engineer|it administrator"),
        T("Network Engineer", "network engineer|network administrator|noc", "", "ccna|routers|firewall|lan/wan"),
        T("Desktop Support Engineer", "desktop support", "it support engineer"),
    )),
    Area("security", signals=("siem", "vulnerability assessment", "vapt", "soc analyst", "ethical hacking", "burp suite", "iso 27001",
                              "incident response", "nmap", "threat hunting"), titles=(
        T("Cyber Security Analyst", "cyber security|cybersecurity|information security|security analyst", "cyber security analyst"),
        T("SOC Analyst", "soc analyst|security operations"),
        T("Security Engineer", "security engineer|application security"),
        T("Penetration Tester", "penetration|vapt|ethical hacker", "", "vapt|burp suite|ethical hacking"),
    )),
    Area("crm platforms", signals=("salesforce", "apex", "servicenow", "dynamics 365", "sap abap", "abap", "sap fico", "sap mm", "sap sd",
                                   "s/4hana", "odoo"), titles=(
        T("Salesforce Developer", "salesforce", "", "salesforce|apex"),
        T("Salesforce Administrator", "salesforce admin", "salesforce developer", "salesforce"),
        T("ServiceNow Developer", "servicenow", "", "servicenow"),
        T("SAP ABAP Developer", "abap", "", "abap|sap abap"),
        T("SAP Consultant", "sap", "", "sap fico|sap mm|sap sd|s/4hana|abap"),
        T("Dynamics 365 Developer", "dynamics 365|d365", "", "dynamics 365"),
        T("Odoo Developer", "odoo", "", "odoo"),
    )),
    Area("design", signals=("user research", "wireframes", "wireframing", "prototyping", "adobe xd", "sketch app", "design systems",
                            "usability testing", "user flows", "interaction design"), titles=(
        T("UI/UX Designer", "ui/ux|ui ux|ux/ui|ux designer|ui designer|user experience|user interface"),
        T("Product Designer", "product designer|product design"),
        T("UX Designer", "ux|user experience", "ui/ux designer"),
        T("UI Designer", "ui designer|visual designer", "ui/ux designer"),
        T("UX Researcher", "ux research|user research", "", "user research|usability testing"),
        T("Web Designer", "web designer"),
    )),
    Area("graphics", signals=("photoshop", "illustrator", "coreldraw", "indesign", "after effects", "premiere pro", "canva", "motion graphics",
                              "video editing", "branding", "davinci resolve"), titles=(
        T("Graphic Designer", "graphic design|visual designer|creative designer"),
        T("Video Editor", "video editor|video editing", "", "premiere pro|video editing|davinci resolve|after effects"),
        T("Motion Graphic Designer", "motion graphic|motion designer", "", "after effects|motion graphics"),
        T("Visual Designer", "visual designer", "graphic designer"),
        T("Creative Designer", "creative designer", "graphic designer"),
    )),
    Area("product", signals=("product roadmap", "product strategy", "product requirements", "prd", "user stories", "go-to-market",
                             "product management", "backlog"), titles=(
        T("Product Manager", "product manager|product management"),
        T("Associate Product Manager", "associate product manager|apm", "product manager"),
        T("Product Owner", "product owner"),
        T("Product Analyst", "product analyst"),
        T("Business Analyst", "business analyst"),
    )),
    Area("project", signals=("pmp", "project planning", "scrum master", "stakeholder management", "risk management", "ms project", "prince2",
                             "project management", "sprint planning"), titles=(
        T("Project Manager", "project manager|project management|delivery manager"),
        T("Project Coordinator", "project coordinator|pmo"),
        T("Scrum Master", "scrum master|agile coach", "", "scrum master|sprint planning"),
        T("Program Manager", "program manager|programme manager"),
    )),
    Area("business analyst", signals=("requirement gathering", "requirements gathering", "brd", "frd", "gap analysis", "process mapping", "uat",
                                      "business analysis", "use cases"), titles=(
        T("Business Analyst", "business analyst|business analysis"),
        T("Functional Consultant", "functional consultant|functional analyst"),
        T("Product Analyst", "product analyst"),
        T("Data Analyst", "data analyst", "", "sql|power bi|tableau"),
    )),
    Area("marketing", signals=("google ads", "facebook ads", "meta ads", "google analytics", "social media marketing", "email marketing",
                               "content marketing", "ppc", "lead generation", "on-page", "off-page", "seo", "sem", "hubspot",
                               "digital marketing", "performance marketing", "campaign management"), titles=(
        T("Digital Marketing Executive", "digital marketing|digital marketer|online marketing"),
        T("SEO Executive", "seo|search engine optimi", "", "seo|on-page|off-page"),
        T("Performance Marketing Executive", "performance market|paid media|ppc|google ads", "performance marketing",
          "google ads|facebook ads|meta ads|ppc|sem|performance marketing"),
        T("Social Media Executive", "social media", "social media executive", "social media marketing|facebook ads|meta ads"),
        T("Marketing Executive", "marketing executive|marketing associate|marketing specialist|marketing manager", "marketing executive"),
        T("Content Marketing Executive", "content market", "content marketing", "content marketing"),
        T("Email Marketing Executive", "email market|crm market", "email marketing", "email marketing|hubspot"),
        T("Growth Marketer", "growth market", "growth marketing"),
    )),
    Area("content", signals=("content writing", "copywriting", "blog writing", "proofreading", "editing", "technical writing", "storytelling",
                             "content strategy", "journalism"), titles=(
        T("Content Writer", "content writer|content writing|content creator|content specialist|content executive"),
        T("Copywriter", "copywriter|copy writer"),
        T("Content Editor", "content editor|copy editor|sub editor|sub-editor", "content editor"),
        T("Technical Writer", "technical writer|documentation", "", "technical writing"),
        T("SEO Content Writer", "seo content", "content writer", "seo"),
    )),
    Area("sales", signals=("lead generation", "cold calling", "b2b sales", "b2c sales", "inside sales", "field sales", "channel sales",
                           "sales targets", "client acquisition", "business development", "key account", "revenue target", "crm software",
                           "zoho crm", "negotiation", "upselling"), titles=(
        T("Sales Executive", "sales executive|sales officer|sales associate|sales representative|sales consultant"),
        T("Business Development Executive", "business development|bde"),
        T("Inside Sales Executive", "inside sales|telesales|tele sales", "inside sales"),
        T("Account Manager", "account manager|key account|client relationship", "account manager"),
        T("Relationship Manager", "relationship manager|relationship executive|relationship officer"),
        T("Area Sales Manager", "area sales|territory", "area sales manager", "field sales|channel sales"),
    )),
    Area("support", signals=("customer support", "customer service", "call handling", "inbound calls", "outbound calls", "chat support",
                             "email support", "voice process", "non-voice", "bpo", "csat", "zendesk", "freshdesk", "escalations"), titles=(
        T("Customer Support Executive", "customer support|customer care|support executive|support associate|customer service"),
        T("Customer Service Representative", "customer service|call center|call centre", "customer support executive"),
        T("Process Associate", "process associate|voice process|non voice|non-voice|bpo"),
        T("Customer Success Executive", "customer success", "customer success"),
        T("Technical Support Executive", "technical support", "", "troubleshooting|technical support"),
        T("Client Servicing Executive", "client servic|client support", "client servicing"),
    )),
    Area("accounts", signals=("tally", "tally prime", "tally erp", "gst", "tds", "bookkeeping", "accounts payable", "accounts receivable",
                              "bank reconciliation", "ledger", "journal entries", "balance sheet", "income tax", "taxation", "invoicing",
                              "financial statements", "auditing", "statutory audit", "month-end", "accounting"), titles=(
        T("Accountant", "accountant|accounting|accounts assistant|accounts associate|accounts officer"),
        T("Accounts Executive", "accounts executive|accounts & finance|accounts and finance", "accounts executive"),
        T("Accounts Payable Executive", "accounts payable|accounts receivable|p2p|o2c", "accounts payable", "accounts payable|accounts receivable|invoicing"),
        T("GST Accountant", "gst|tally", "accountant", "gst|tally|tally prime|tally erp"),
        T("Tax Associate", "tax|taxation", "tax associate", "tds|income tax|taxation|gst"),
        T("Audit Associate", "audit", "audit associate", "auditing|statutory audit"),
        T("Finance Executive", "finance executive|finance associate|finance officer"),
    )),
    Area("finance", signals=("financial modeling", "financial modelling", "valuation", "equity research", "budgeting", "forecasting", "variance analysis",
                             "financial analysis", "credit analysis", "underwriting", "investment banking", "mutual funds", "fp&a", "loan processing"), titles=(
        T("Financial Analyst", "financial analyst|finance analyst|fp&a"),
        T("Finance Executive", "finance executive|finance associate|finance officer"),
        T("Credit Analyst", "credit analyst|credit officer|underwriter", "", "credit analysis|underwriting|loan processing"),
        T("Investment Analyst", "investment analyst|equity research|research analyst", "investment analyst", "valuation|equity research|investment banking"),
        T("Relationship Manager", "relationship manager|relationship officer", "", "mutual funds|loan processing"),
    )),
    Area("hr", signals=("talent acquisition", "end-to-end recruitment", "recruitment", "sourcing candidates", "onboarding", "payroll", "employee engagement",
                        "hr operations", "hr policies", "screening", "naukri portal", "hris", "statutory compliance", "employee relations",
                        "performance appraisal"), titles=(
        T("HR Executive", "hr executive|human resource|hr associate|hr officer|hr coordinator|hr operations"),
        T("HR Recruiter", "recruiter|recruitment|recruiting", "recruiter"),
        T("Talent Acquisition Specialist", "talent acquisition", "talent acquisition"),
        T("HR Generalist", "hr generalist|hrbp|hr business partner", "hr generalist"),
        T("Payroll Executive", "payroll", "", "payroll"),
        T("IT Recruiter", "it recruiter|technical recruiter|us it", "recruiter", "it recruitment|technical recruitment"),
    )),
    Area("operations", signals=("data entry", "ms office", "documentation", "office administration", "scheduling", "vendor management", "filing",
                                "back office", "process improvement", "front office", "travel arrangements", "calendar management"), titles=(
        T("Operations Executive", "operations executive|operations associate|operations specialist|operations analyst"),
        T("Back Office Executive", "back office|data entry|backend executive", "back office executive"),
        T("Admin Executive", "admin executive|administrative|office admin|administration|office assistant", "admin executive"),
        T("Data Entry Operator", "data entry", "", "data entry"),
        T("Executive Assistant", "executive assistant|personal assistant|secretary", "", "calendar management|travel arrangements"),
    )),
    Area("supply chain", signals=("supply chain", "logistics", "procurement", "inventory management", "warehouse", "sourcing", "purchase orders",
                                  "dispatch", "sap mm", "vendor development", "import export", "stock"), titles=(
        T("Supply Chain Executive", "supply chain"),
        T("Logistics Executive", "logistics|dispatch|transport", "logistics executive"),
        T("Purchase Executive", "purchase|procurement|buyer|sourcing", "purchase executive"),
        T("Warehouse Executive", "warehouse|inventory|store executive|store keeper", "warehouse executive"),
        T("Inventory Analyst", "inventory", "warehouse executive"),
    )),
    Area("mechanical", signals=("autocad", "solidworks", "catia", "creo", "ansys", "cnc", "gd&t", "lean manufacturing", "six sigma", "production planning",
                                "preventive maintenance", "hvac", "machining", "quality control", "5s", "kaizen"), titles=(
        T("Mechanical Engineer", "mechanical"),
        T("Production Engineer", "production engineer|production supervisor|manufacturing engineer|production executive"),
        T("Design Engineer", "design engineer|cad engineer|cad designer", "mechanical design engineer", "autocad|solidworks|catia|creo"),
        T("Quality Engineer", "quality engineer|quality control|quality inspector|qc engineer", "", "quality control|six sigma|gd&t"),
        T("Maintenance Engineer", "maintenance", "", "preventive maintenance|hvac"),
        T("CAD Designer", "cad|draftsman|drafter", "", "autocad|solidworks|catia|creo"),
    )),
    Area("civil", signals=("staad pro", "staad", "revit", "site execution", "quantity surveying", "boq", "estimation", "structural design", "etabs",
                           "concrete", "site supervision", "construction", "bar bending", "total station", "primavera"), titles=(
        T("Civil Engineer", "civil"),
        T("Site Engineer", "site engineer|site supervisor|construction engineer"),
        T("Quantity Surveyor", "quantity surveyor|billing engineer|estimation", "", "quantity surveying|boq|estimation"),
        T("Structural Engineer", "structural", "", "staad pro|staad|etabs|structural design"),
        T("Planning Engineer", "planning engineer", "", "primavera"),
        T("BIM Engineer", "bim|revit", "", "revit"),
    )),
    Area("electrical", signals=("plc", "scada", "electrical maintenance", "switchgear", "transformer", "wiring", "power systems", "electrical design",
                                "substation", "motor control", "embedded c", "pcb design", "microcontroller", "vlsi", "verilog", "arduino"), titles=(
        T("Electrical Engineer", "electrical"),
        T("Electrical Maintenance Engineer", "maintenance engineer|electrical maintenance", "electrical engineer", "electrical maintenance|switchgear|transformer"),
        T("Automation Engineer", "plc|scada|automation engineer|instrumentation", "plc engineer", "plc|scada"),
        T("Embedded Engineer", "embedded|firmware", "embedded engineer", "embedded c|microcontroller|arduino"),
        T("VLSI Engineer", "vlsi|rtl|asic|verification engineer", "", "vlsi|verilog"),
        T("Hardware Engineer", "hardware engineer|pcb", "", "pcb design"),
    )),
    Area("teaching", signals=("lesson planning", "lesson plans", "classroom management", "curriculum", "teaching", "b.ed", "students", "cbse", "icse",
                              "tutoring", "e-learning", "parent-teacher"), titles=(
        T("Teacher", "teacher|faculty|tgt|pgt|prt|educator"),
        T("Subject Matter Expert", "subject matter expert|sme|academic"),
        T("Online Tutor", "tutor", "", ""),
        T("Academic Counsellor", "counsellor|counselor|admission", "academic counsellor"),
        T("Trainer", "trainer|instructor"),
        T("Curriculum Developer", "curriculum|content developer|instructional", "instructional designer", "curriculum|e-learning"),
    )),
    Area("nursing", signals=("patient care", "icu", "gnm", "anm", "b.sc nursing", "bsc nursing", "vital signs", "nursing", "iv cannulation", "ward",
                             "medication administration", "operation theatre"), titles=(
        T("Staff Nurse", "nurse|nursing"),
        T("ICU Nurse", "icu", "staff nurse", "icu"),
        T("Nursing Officer", "nursing officer|nursing superintendent", "staff nurse"),
        T("Patient Care Coordinator", "patient care|patient coordinator|care coordinator"),
        T("Clinical Coordinator", "clinical coordinator|clinical research", "clinical coordinator"),
    )),
    Area("pharma", signals=("b.pharm", "d.pharm", "m.pharm", "pharmacist", "dispensing", "pharmacovigilance", "gmp", "hplc", "drug safety",
                            "clinical research", "medical representative", "regulatory affairs", "formulation"), titles=(
        T("Pharmacist", "pharmacist|pharmacy"),
        T("Drug Safety Associate", "drug safety|pharmacovigilance", "pharmacovigilance", "pharmacovigilance|drug safety"),
        T("Clinical Research Associate", "clinical research|clinical trial", "", "clinical research"),
        T("Medical Representative", "medical representative|medical sales|pharma sales"),
        T("Quality Control Chemist", "chemist|qc executive|quality control", "qc chemist", "hplc|gmp"),
        T("Regulatory Affairs Associate", "regulatory", "", "regulatory affairs"),
    )),
    Area("legal", signals=("llb", "ll.b", "legal drafting", "contract drafting", "litigation", "legal research", "advocate", "corporate law",
                           "company secretary", "due diligence"), titles=(
        T("Legal Associate", "legal|lawyer|advocate|associate counsel"),
        T("Legal Executive", "legal executive|legal officer", "legal associate"),
        T("Contract Specialist", "contract specialist|contracts manager|contract management", "", "contract drafting"),
        T("Compliance Officer", "compliance"),
        T("Company Secretary", "company secretary", "", "company secretary"),
    )),
    Area("hospitality", signals=("hotel management", "front office", "food production", "housekeeping", "f&b", "guest relations", "kitchen", "chef",
                                 "room reservations", "banquet", "restaurant"), titles=(
        T("Front Office Executive", "front office|front desk|receptionist|guest relation", "", "front office|guest relations|room reservations|hotel management"),
        T("Hotel Operations Executive", "hotel|hospitality|guest service", "hotel operations"),
        T("Food and Beverage Executive", "f&b|food and beverage|food & beverage|restaurant|steward|captain", "restaurant manager", "f&b|restaurant|banquet"),
        T("Chef", "chef|commis|cook|kitchen", "", "food production|kitchen|chef"),
        T("Housekeeping Executive", "housekeeping", "", "housekeeping"),
    )),
)
BY_KEY = {a.key: a for a in AREAS}
_ALL: dict[str, Title] = {"software engineer": _SE}
for _a in AREAS:
    for _t in _a.titles:
        _ALL.setdefault(_t.name.lower(), _t)
_SOFTWARE = {t.name for a in AREAS if a.software for t in a.titles} | {_SE.name}
# Titles that could be any software job: the skills check decides. Only for people who do software.
GENERIC_SOFTWARE = ("software engineer", "software developer", "sde", "developer", "engineer")
# Words that say nothing about the work on their own ("Developer", "Executive").
_FILLER = {"developer", "engineer", "executive", "specialist", "associate", "officer", "senior", "junior", "sr", "jr", "lead", "staff",
           "intern", "trainee", "fresher", "professional", "stack", "level", "entry", "mid"}


def _rx(word: str) -> str:
    """A word at its start ("react" finds "ReactJS"); short ones only whole ("hr" is not in "Chris", "sde" not in "sdet")."""
    tail = r"(?![a-z0-9])" if len(re.sub(r"[^a-z0-9]", "", word)) <= 4 else ""
    # "java" must never find "JavaScript", however long the word is
    return rf"(?<![a-z0-9.]){re.escape(word)}{tail}" if word != "java" else r"(?<![a-z0-9])java(?![a-z0-9])"


@lru_cache(maxsize=4096)
def _any_of(words: tuple[str, ...]) -> re.Pattern | None:
    return re.compile("|".join(_rx(w) for w in words)) if words else None


def _has(text: str, words) -> bool:
    """One of the words is in the (lowercase) text. One compiled pattern for all: a search asks this thousands of times."""
    rx = _any_of(tuple(words))
    return bool(rx and rx.search(text))


def _clean(role: str) -> str:
    return re.sub(r"\s+", " ", str(role or "").lower()).strip(" ,.-")


@lru_cache(maxsize=4096)
def _known(role: str) -> list[Title]:
    """The table's titles a role the user typed belongs to ("Sr React.js Engineer" -> React Developer)."""
    low = _clean(role)
    if low in _ALL:
        return [_ALL[low]]
    hits = [(t, max((len(w) for w in t.words if re.search(_rx(w), low)), default=0)) for t in _ALL.values()]
    best = max((n for _t, n in hits), default=0)
    return [t for t, n in hits if n and n == best][:1]


def words_of(role: str) -> list[str]:
    """Words in a job's title that make it this role."""
    low = _clean(role)
    known = _known(role)
    if known:
        return list(known[0].words)
    core = " ".join(w for w in low.split() if w not in _FILLER)
    return [core if core and len(core.split()) >= max(1, len(low.split()) - 1) else low] if low else []


def is_software(roles: list[str]) -> bool:
    """Somebody who writes software: posts called just "Engineer" may be for them. Not a tester or a Power BI developer."""
    return any(any(t.name in _SOFTWARE for t in known) if (known := _known(r)) else bool(re.search(r"\b(developer|programmer|software engineer)\b", _clean(r)))
               for r in roles)


def title_words(roles: list[str]) -> list[str]:
    """What a job's title must name one of (search.title_must_include). Works for a role we don't know too."""
    out = [w for r in roles for w in [*words_of(r), _clean(r)]]
    if is_software(roles):
        out += GENERIC_SOFTWARE
    return list(dict.fromkeys(w for w in out if w))


def names_role(title: str, roles: list[str]) -> bool:
    """The job's title itself says it is one of these roles (not just "Engineer")."""
    return _has((title or "").lower(), [w for r in roles for w in words_of(r)])


def search_terms(roles: list[str]) -> list[str]:
    """The searches that cover these roles, the most wanted first. Every spelling of a job becomes the same search, so
    all users share its answer."""
    out = []
    for r in roles:
        known = _known(r)
        out.append(known[0].search if known else _clean(r))
    return list(dict.fromkeys(x for x in out if x))


# ------------------------------------------------------------------ from skills to roles
def _signals(text: str) -> dict[str, Counter]:
    """{area: how often each of its words is in the text}. Areas with skill categories also count those skills."""
    low = text.lower()
    found = S.extract(text)
    times: Counter = Counter()
    for skill in found:
        names = S.SKILLS[skill][1] or [skill.lower()]
        times[skill] = max(1, sum(len(re.findall(rf"(?<![a-z0-9]){re.escape(a)}(?![a-z0-9])", low)) for a in names))
    out: dict[str, Counter] = {}
    for a in AREAS:
        c: Counter = Counter()
        for w in a.signals:
            n = len(re.findall(rf"(?<![a-z0-9]){re.escape(w)}(?![a-z0-9])", low))
            if n:
                c[w] = n
        for skill, n in times.items():
            if S.category(skill) in a.cats:
                c[skill.lower()] = n
        out[a.key] = c
    for area, names in (("data analyst", ("Power BI", "Tableau")), ("data analyst", ("Excel", "SQL", "Statistics")),
                        ("data science", ("Machine learning", "Deep learning", "PyTorch", "TensorFlow", "LLMs / GenAI", "NLP", "Computer vision", "Pandas")),
                        ("data engineering", ("Spark", "Airflow", "ETL", "Snowflake", "BigQuery")), ("qa", ("Selenium", "Playwright", "Cypress")),
                        ("design", ("Figma",)), ("security", ("Security",))):
        weak = names[0] == "Excel"   # everybody has Excel and SQL: they count only beside real analysis words
        for n in names:
            if times[n] and (not weak or out[area]):
                out[area][n.lower()] = times[n]
    return out


def _named(text: str, current: str) -> Counter:
    """Areas whose job titles the person has had: now, at the top of the resume, or in a line of their history."""
    out: Counter = Counter()
    lines = [ln.strip().lower() for ln in text.splitlines() if ln.strip()]
    places = [(current.lower(), 12)] if current else []
    places += [(ln, 8 if i < 5 else 3) for i, ln in enumerate(lines[:200]) if len(ln) <= 110]
    for ln, weight in places:
        for a in AREAS:
            base = [t for t in a.titles if not t.need]
            # a history line names the job in full; single skills ("react") are not a title
            if _has(ln, [w for t in base for w in t.words if " " in w or w in ("devops", "accountant", "recruiter", "nurse", "teacher", "pharmacist",
                                                                              "copywriter", "sdet", "fullstack", "frontend", "backend", "chef")]):
                out[a.key] += weight
    return out


def _fits(t: Title, have: set[str]) -> bool:
    return all(any(w in have for w in group) for group in t.need)


def areas_of(text: str, skills: list[str] | None = None, current: str = "") -> list[str]:
    """The kinds of work this is, the strongest first ([] = we can't tell)."""
    whole = f"{text or ''}\n{', '.join(skills or [])}"
    sig, named = _signals(whole), _named(text or "", current)
    score: dict[str, float] = {}
    for a in AREAS:
        c = sig[a.key]
        if len(c) >= MIN_SIGNALS or named[a.key]:
            score[a.key] = len(c) * 2 + min(sum(c.values()), 30) * 0.5 + named[a.key]
    fe, be = len(sig["frontend"]), len(sig["backend"])
    fe_n, be_n = sum(sig["frontend"].values()), sum(sig["backend"].values())
    both = fe and be and min(fe_n, be_n) >= 0.4 * max(fe_n, be_n) and _makes_pages(sig["frontend"]) and _runs_servers(sig["backend"])
    if both or named["full stack"]:
        score["full stack"] = max(score.get("frontend", 0), score.get("backend", 0)) + 1 + named["full stack"]
    elif fe or be:  # two strong skills already say it: "React, Node" typed by hand is no full resume
        side = "frontend" if fe_n >= be_n else "backend"
        score.setdefault(side, 2 * max(fe, be))
    if not score:
        # A short list of skills: the best area, if one stands out.
        few = sorted(((len(c), k) for k, c in sig.items() if c), reverse=True)
        return [few[0][1]] if few and (len(few) == 1 or few[0][0] > few[1][0]) else []
    return sorted(score, key=lambda k: -score[k])


_FRAMEWORKS = {"react", "angular", "vue", "next.js", "nuxt", "svelte"}
_SERVERS = {"node.js", "express.js", "nestjs", "django", "flask", "fastapi", "spring boot", ".net", "laravel", "ruby on rails"}


def _makes_pages(c: Counter) -> bool:
    return bool(_FRAMEWORKS & set(c)) or len(c) >= 3


def _runs_servers(c: Counter) -> bool:
    return bool(_SERVERS & set(c))


_LEVEL = re.compile(r"^(?:(?:senior|sr|junior|jr|lead|trainee)\b\.?\s*)+(?=\S)", re.I)
_NO_TITLE = re.compile(r"\b(student|fresher|unemployed|none|n/?a|not working|looking for)\b", re.I)


def _own_title(current: str) -> str:
    """"Sr. Pastry Chef" -> "Pastry Chef"; nothing for "Student" or "Fresher", which no employer searches for."""
    t = re.sub(r"\s+", " ", current or "").strip(" ,.-")
    if len(t) < 3 or len(t) > 60 or _NO_TITLE.search(t):
        return ""
    return _LEVEL.sub("", t)


def suggest(text: str = "", skills: list[str] | None = None, current: str = "", limit: int = MAX_ROLES) -> dict:
    """{"roles": filled in, "more": offered as chips, "areas": [...]}. Empty when the text says too little to tell."""
    areas = areas_of(text, skills, current)
    if not areas:
        # Work the table doesn't know (a pastry chef, a pilot): the title this person has today is their role.
        own = _own_title(current)
        return {"roles": [own] if own else [], "more": [], "areas": []}
    whole = f"{text or ''}\n{', '.join(skills or [])}"
    sig = _signals(whole)
    times: Counter = Counter()
    for c in sig.values():
        times.update(c)
    have = {s.lower() for s in S.extract(whole)} | set(times)
    main = BY_KEY[areas[0]]

    def of(area: Area) -> list[str]:
        base = [t.name for t in area.titles if not t.need]
        by_skill = [t for t in area.titles if t.need and _fits(t, have)]
        # the skills used most come first: "Node.js Developer" before "PHP Developer" for somebody who knows a bit of PHP
        weight = {t.name: min(max((times[w] for w in g), default=0) for g in t.need) for t in by_skill}
        top = max(weight.values(), default=0)
        strong = sorted((t.name for t in by_skill if weight[t.name] >= 0.2 * top), key=lambda n: -weight[n])
        return [*base[:1], *strong, *base[1:]]

    own = of(main)
    if main.key == "full stack":
        fe, be = of(BY_KEY["frontend"]), of(BY_KEY["backend"])
        # one stack title of each side, then the two broad names
        own = [*own[:2], *fe[1:2], *be[1:2], fe[0], be[0], _SE.name, *fe[2:4], *be[2:3]]
    elif main.software:
        own = [*own[:4], _SE.name, *own[4:]]
        if main.key in ("frontend", "backend") and "full stack" not in areas:
            own = list(dict.fromkeys(own))
    own = list(dict.fromkeys(own))
    roles = own[:limit]
    more = own[limit:]
    for k in (*main.near, *areas[1:3]):
        more += of(BY_KEY[k])[:4]
    seen = {r.lower() for r in roles}
    more = [m for m in dict.fromkeys(more) if m.lower() not in seen][:8]
    return {"roles": roles, "more": more, "areas": areas[:3]}


def work_skills(text: str, areas: list[str], limit: int = 15) -> list[str]:
    """The words of this person's own (non-software) work found in the resume, most used first: an accountant's skills are
    "gst" and "tally", which the software skills list doesn't know."""
    sig = _signals(text or "")
    c: Counter = Counter()
    for k in areas[:2]:
        for w in BY_KEY[k].signals:
            if sig[k][w]:
                c[w] = sig[k][w]
    return [w for w, _n in c.most_common(limit)]
