-- Salary pages: how many recent jobs state a real salary, in what format, per role and city?  Changes nothing:
-- only SELECTs plus one TEMP view (private to this session), inside a transaction that ends in ROLLBACK.
--
-- Run against the database (dev or live):
--   psql "$DATABASE_URL" -f scripts/seo-salary-report.sql > seo-salary-report.txt
-- (dev database: npm run db, then:  docker compose -f docker-compose.dev.yml exec -T db psql -U applyalter applyalter < scripts/seo-salary-report.sql)
--
-- "Recent" = seen by a search in the last 30 days (seo_jobs.WINDOW_DAYS). "Distinct" = one per company + title.
-- Adzuna caveat: until the salary_is_predicted fix (agent/sources.py) Adzuna rows could carry Adzuna's own
-- estimate instead of the advertised pay, and the two can't be told apart. So every count below is given twice:
-- all sources, and without Adzuna (surely real). Rows fetched after the fix are clean; the old ones age out.

BEGIN;

CREATE TEMP VIEW sal_jobs AS
SELECT j.*,
  nullif(trim(coalesce(j.salary, '')), '') AS sal,
  CASE
    WHEN l ~ '(bangalore|bengaluru)'              THEN 'Bangalore'
    WHEN l ~ 'hyderabad|secunderabad'             THEN 'Hyderabad'
    WHEN l ~ 'pune'                               THEN 'Pune'
    WHEN l ~ '(chennai|madras)'                   THEN 'Chennai'
    WHEN l ~ '(mumbai|bombay|navi mumbai|thane)'  THEN 'Mumbai'
    WHEN l ~ '(gurgaon|gurugram)'                 THEN 'Gurgaon'
    WHEN l ~ 'noida'                              THEN 'Noida'
    WHEN l ~ '(new delhi|delhi|ncr)'              THEN 'Delhi'
    WHEN l ~ '(kolkata|calcutta)'                 THEN 'Kolkata'
    WHEN l ~ 'ahmedabad'                          THEN 'Ahmedabad'
    WHEN l ~ 'jaipur'                             THEN 'Jaipur'
    WHEN l ~ '(kochi|cochin|trivandrum|thiruvananthapuram)' THEN 'Kerala'
    WHEN l ~ '(chandigarh|mohali)'                THEN 'Chandigarh'
    WHEN l ~ 'indore'                             THEN 'Indore'
    WHEN l ~ 'coimbatore'                         THEN 'Coimbatore'
    WHEN l ~ 'india'                              THEN 'India (other/unspecified)'
    WHEN remote = 1                               THEN 'Remote (not India-specific)'
    ELSE 'Outside India'
  END AS city,
  CASE
    WHEN t ~ '(full[- ]?stack|mern|mean stack)'                    THEN 'Full Stack Developer'
    WHEN t ~ '(front[- ]?end|react|angular|vue|ui developer)'      THEN 'Frontend Developer'
    WHEN t ~ '(back[- ]?end|node|django|golang|spring)'            THEN 'Backend Developer'
    WHEN t ~ '(android|ios|flutter|react native|mobile)'           THEN 'Mobile Developer'
    WHEN t ~ 'data analyst|business intelligence|power bi|tableau' THEN 'Data Analyst'
    WHEN t ~ 'data scien'                                          THEN 'Data Scientist'
    WHEN t ~ 'data engineer'                                       THEN 'Data Engineer'
    WHEN t ~ '(machine learning|ml engineer|ai engineer|\mai\M|llm|gen ?ai)' THEN 'AI / ML Engineer'
    WHEN t ~ '(devops|sre|site reliability|cloud engineer|platform engineer)' THEN 'DevOps / Cloud Engineer'
    WHEN t ~ '(qa|quality assurance|test engineer|sdet|tester|automation test)' THEN 'QA / Test Engineer'
    WHEN t ~ '(ui/ux|ux|product designer|ui designer|graphic designer)' THEN 'UI/UX Designer'
    WHEN t ~ 'product manager|product owner'                       THEN 'Product Manager'
    WHEN t ~ 'business analyst'                                    THEN 'Business Analyst'
    WHEN t ~ '(java\M|python|\.net|dotnet|php|ruby|c\+\+)'         THEN 'Software Developer (language)'
    WHEN t ~ '(software engineer|software developer|\msde\M|programmer)' THEN 'Software Engineer'
    WHEN t ~ '(sales|business development|bde\M|account executive)' THEN 'Sales / Business Development'
    WHEN t ~ '(marketing|seo|content writer|social media)'         THEN 'Marketing / Content'
    WHEN t ~ '(\mhr\M|human resources|recruiter|talent acquisition)' THEN 'HR / Recruiter'
    WHEN t ~ '(accountant|finance|accounts|audit|\mca\M)'          THEN 'Accounts / Finance'
    WHEN t ~ '(customer support|customer success|customer service|support engineer)' THEN 'Customer Support'
    ELSE 'Other'
  END AS role,
  -- Rough currency/period guess from the text, only to see which formats a parser must handle.
  CASE
    WHEN coalesce(j.salary, '') = ''                                   THEN 'none'
    WHEN lower(j.salary) ~ '(₹|inr|\mrs\.?|lpa|lakh|lac\M|crore)'      THEN 'INR (marked)'
    WHEN lower(j.salary) ~ '(\$|usd|€|eur|£|gbp|aud|cad|sgd|aed)'      THEN 'foreign currency'
    WHEN j.salary ~ '^[0-9][0-9,. ]*(- *[0-9][0-9,. ]*)?$'             THEN 'bare number'
    ELSE 'other text'
  END AS sal_kind
FROM (
  SELECT job_pool.*, lower(coalesce(location, '')) AS l, lower(coalesce(title, '')) AS t
  FROM job_pool
  WHERE fetched_at >= to_char(now() - interval '30 days', 'YYYY-MM-DD"T"HH24:MI:SS')
) j;

\echo '== 1. Salary fill rate by source (recent, India only) =='
SELECT source, count(*) AS jobs, count(sal) AS with_salary,
       round(100.0 * count(sal) / nullif(count(*), 0), 1) AS pct
FROM sal_jobs WHERE city NOT IN ('Outside India', 'Remote (not India-specific)')
GROUP BY source ORDER BY with_salary DESC;

\echo '== 2. Salary formats by source (India only) =='
SELECT source, sal_kind, count(*) AS n
FROM sal_jobs WHERE sal IS NOT NULL AND city NOT IN ('Outside India', 'Remote (not India-specific)')
GROUP BY source, sal_kind ORDER BY source, n DESC;

\echo '== 3. Most common salary shapes (digits shown as 9), India only =='
SELECT source, regexp_replace(sal, '[0-9]', '9', 'g') AS shape, count(*) AS n, min(sal) AS example
FROM sal_jobs WHERE sal IS NOT NULL AND city NOT IN ('Outside India', 'Remote (not India-specific)')
GROUP BY source, shape ORDER BY n DESC LIMIT 60;

\echo '== 4. Role x city: distinct jobs with a salary (all sources / without Adzuna) =='
SELECT role, city,
       count(DISTINCT lower(company) || '|' || lower(title)) FILTER (WHERE sal IS NOT NULL) AS with_salary,
       count(DISTINCT lower(company) || '|' || lower(title)) FILTER (WHERE sal IS NOT NULL AND source <> 'adzuna') AS without_adzuna,
       count(DISTINCT lower(company)) FILTER (WHERE sal IS NOT NULL AND source <> 'adzuna') AS companies_wo_adzuna
FROM sal_jobs
WHERE role <> 'Other' AND city NOT IN ('Outside India', 'Remote (not India-specific)')
GROUP BY role, city
HAVING count(*) FILTER (WHERE sal IS NOT NULL) >= 5
ORDER BY without_adzuna DESC, with_salary DESC LIMIT 80;

\echo '== 5. How many salary pages per threshold (role x city, India incl. the india-wide page) =='
WITH rc AS (
  SELECT role, city,
         count(DISTINCT lower(company) || '|' || lower(title)) FILTER (WHERE sal IS NOT NULL) AS n_all,
         count(DISTINCT lower(company) || '|' || lower(title)) FILTER (WHERE sal IS NOT NULL AND source <> 'adzuna') AS n_real,
         count(DISTINCT lower(company)) FILTER (WHERE sal IS NOT NULL AND source <> 'adzuna') AS c_real
  FROM sal_jobs
  WHERE role <> 'Other' AND city NOT IN ('Outside India', 'Remote (not India-specific)')
  GROUP BY GROUPING SETS ((role, city), (role))
)
SELECT count(*) FILTER (WHERE n_all  >= 10)                AS pages_10_all_sources,
       count(*) FILTER (WHERE n_real >= 10 AND c_real >= 3) AS pages_10_without_adzuna,
       count(*) FILTER (WHERE n_real >= 20 AND c_real >= 5) AS pages_20_without_adzuna
FROM rc;

\echo '== 6. Adzuna rows: share with salary by fetch date (falls after the predicted-salary fix ships) =='
SELECT left(fetched_at, 10) AS day, count(*) AS jobs, count(sal) AS with_salary,
       round(100.0 * count(sal) / nullif(count(*), 0), 1) AS pct
FROM sal_jobs WHERE source = 'adzuna'
GROUP BY day ORDER BY day DESC LIMIT 30;

ROLLBACK;
