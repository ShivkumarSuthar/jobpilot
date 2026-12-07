-- Programmatic SEO: how much job data is there per role and city?  Changes nothing: only SELECTs plus one
-- TEMP view (private to this session), all inside a transaction that ends in ROLLBACK.
--
-- Run against the database (dev or live):
--   psql "$DATABASE_URL" -f scripts/seo-pool-report.sql > seo-pool-report.txt
-- (dev database: npm run db, then:  docker compose -f docker-compose.dev.yml exec -T db psql -U applyalter applyalter < scripts/seo-pool-report.sql)
--
-- "Recent" = seen by a search in the last 60 days, the same window market.py uses for resume scores.
-- "Distinct" = one row per company + title, so 40 copies of one opening count once.

BEGIN;

\echo '== 1. Pool size =='
SELECT count(*)                                                     AS total_jobs,
       count(*) FILTER (WHERE fetched_at >= to_char(now() - interval '60 days', 'YYYY-MM-DD"T"HH24:MI:SS')) AS recent_60d,
       count(*) FILTER (WHERE tagged = 1)                            AS skills_read,
       count(*) FILTER (WHERE exp_min IS NOT NULL)                   AS with_experience,
       round(avg(length(coalesce(description, ''))))                 AS avg_description_chars
FROM job_pool;

\echo '== 2. Recent jobs by source =='
SELECT source, count(*) AS jobs
FROM job_pool
WHERE fetched_at >= to_char(now() - interval '60 days', 'YYYY-MM-DD"T"HH24:MI:SS')
GROUP BY source ORDER BY jobs DESC;

-- Classify each recent job once: city and role family from the location and title.
CREATE TEMP VIEW seo_jobs AS
SELECT j.*,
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
  (exp_min IS NOT NULL AND exp_min <= 1) AS fresher
FROM (
  SELECT job_pool.*, lower(coalesce(location, '')) AS l, lower(coalesce(title, '')) AS t
  FROM job_pool
  WHERE fetched_at >= to_char(now() - interval '60 days', 'YYYY-MM-DD"T"HH24:MI:SS')
) j;

\echo '== 3. Recent jobs by city (distinct company+title) =='
SELECT city, count(DISTINCT lower(company) || '|' || lower(title)) AS distinct_jobs, count(DISTINCT lower(company)) AS companies
FROM seo_jobs GROUP BY city ORDER BY distinct_jobs DESC;

\echo '== 4. Recent jobs by role, India only (distinct) =='
SELECT role, count(DISTINCT lower(company) || '|' || lower(title)) AS distinct_jobs,
       count(DISTINCT lower(company) || '|' || lower(title)) FILTER (WHERE fresher) AS fresher_jobs
FROM seo_jobs WHERE city NOT IN ('Outside India', 'Remote (not India-specific)')
GROUP BY role ORDER BY distinct_jobs DESC;

\echo '== 5. Role x city pages with enough data (>= 15 distinct jobs from >= 5 companies) =='
SELECT role, city, count(DISTINCT lower(company) || '|' || lower(title)) AS distinct_jobs, count(DISTINCT lower(company)) AS companies
FROM seo_jobs
WHERE role <> 'Other' AND city NOT IN ('Outside India', 'Remote (not India-specific)', 'India (other/unspecified)')
GROUP BY role, city
HAVING count(DISTINCT lower(company) || '|' || lower(title)) >= 15 AND count(DISTINCT lower(company)) >= 5
ORDER BY distinct_jobs DESC;

\echo '== 6. How many pages per threshold (role x city) =='
WITH rc AS (
  SELECT role, city, count(DISTINCT lower(company) || '|' || lower(title)) AS n, count(DISTINCT lower(company)) AS c
  FROM seo_jobs
  WHERE role <> 'Other' AND city NOT IN ('Outside India', 'Remote (not India-specific)', 'India (other/unspecified)')
  GROUP BY role, city
)
SELECT count(*) FILTER (WHERE n >= 10 AND c >= 3)  AS pages_at_10_jobs,
       count(*) FILTER (WHERE n >= 15 AND c >= 5)  AS pages_at_15_jobs,
       count(*) FILTER (WHERE n >= 30 AND c >= 8)  AS pages_at_30_jobs
FROM rc;

\echo '== 7. Top 30 hiring companies in India (distinct titles, recent) =='
SELECT company, count(DISTINCT lower(title)) AS openings, string_agg(DISTINCT city, ', ') AS cities
FROM seo_jobs WHERE city NOT IN ('Outside India', 'Remote (not India-specific)') AND coalesce(company, '') <> ''
GROUP BY company ORDER BY openings DESC LIMIT 30;

\echo '== 8. Sample of "Other" titles in India (to spot missing role families) =='
SELECT title, count(*) AS n FROM seo_jobs
WHERE role = 'Other' AND city NOT IN ('Outside India', 'Remote (not India-specific)')
GROUP BY title ORDER BY n DESC LIMIT 40;

ROLLBACK;
