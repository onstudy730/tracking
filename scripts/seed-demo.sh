#!/usr/bin/env bash
# Seed clearly labelled demo data for local walkthroughs.
# Development only. Requires the Compose stack to be running.
set -euo pipefail
cd "$(dirname "$0")/.."

set -a
# shellcheck disable=SC1091
. ./.env
set +a

BASE_URL=${BASE_URL:-http://127.0.0.1:8080}
DEMO_PASSWORD=${DEMO_PASSWORD:-Demo1234}
MYSQL=(docker compose exec -T db mysql --protocol=TCP -h 127.0.0.1 -u exam_app "-p${DB_PASSWORD}" exam_platform -Nse)

json() { jq -er "$1"; }

auth_call() {
  local path=$1 body=$2
  curl -fsS -X POST "${BASE_URL}${path}" -H 'Content-Type: application/json' -d "$body"
}

ensure_student() {
  local username=$1 full_name=$2 response token
  response=$(auth_call /api/auth/register "{\"username\":\"${username}\",\"fullName\":\"${full_name}\",\"password\":\"${DEMO_PASSWORD}\"}" 2>/dev/null || true)
  token=$(printf '%s' "$response" | jq -r '.token // empty')
  if [[ -z "$token" ]]; then
    response=$(auth_call /api/auth/login "{\"username\":\"${username}\",\"password\":\"${DEMO_PASSWORD}\"}")
    token=$(printf '%s' "$response" | jq -er '.token')
  fi
  printf '%s' "$token"
}

# The two demo students share the known demo password. The teacher account reuses
# the same BCrypt hash so this script never stores a plaintext password in SQL.
student_token=$(ensure_student demo.student "Demo Student")
student2_token=$(ensure_student demo.student2 "Demo Student Two")
student_id=$("${MYSQL[@]}" "SELECT id FROM user WHERE username='demo.student'")
student2_id=$("${MYSQL[@]}" "SELECT id FROM user WHERE username='demo.student2'")
hash=$("${MYSQL[@]}" "SELECT password_hash FROM user WHERE username='demo.student'")
"${MYSQL[@]}" "INSERT INTO user (id, username, full_name, role, password_hash, active, session_version)
  VALUES (UUID(), 'demo.teacher', 'Demo Teacher', 'TEACHER', '${hash}', TRUE, 0)
  ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash), role='TEACHER', active=TRUE;" >/dev/null
"${MYSQL[@]}" "INSERT INTO user (id, username, full_name, role, password_hash, active, session_version)
  VALUES (UUID(), 'demo.admin', 'Demo Admin', 'ADMIN', '${hash}', TRUE, 0)
  ON DUPLICATE KEY UPDATE password_hash=VALUES(password_hash), role='ADMIN', active=TRUE;" >/dev/null
teacher_token=$(auth_call /api/auth/login "{\"username\":\"demo.teacher\",\"password\":\"${DEMO_PASSWORD}\"}" | jq -er '.token')

# Re-running the seed removes only the demo teacher's previous exams, never real data.
"${MYSQL[@]}" "
  DELETE s FROM submission s JOIN exam_session es ON s.session_id = es.id
    JOIN exam e ON es.exam_id = e.id JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE f FROM flag_instance f JOIN exam_session es ON f.session_id = es.id
    JOIN exam e ON es.exam_id = e.id JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE t FROM target_instance t JOIN exam_session es ON t.session_id = es.id
    JOIN exam e ON es.exam_id = e.id JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE h FROM session_hint h JOIN exam_session es ON h.session_id = es.id
    JOIN exam e ON es.exam_id = e.id JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE a FROM session_answer a JOIN exam_session es ON a.session_id = es.id
    JOIN exam e ON es.exam_id = e.id JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE g FROM agent_event g JOIN exam_session es ON g.session_id = es.id
    JOIN exam e ON es.exam_id = e.id JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE v FROM vpn_peer v JOIN exam_session es ON v.session_id = es.id
    JOIN exam e ON es.exam_id = e.id JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE c FROM challenge c JOIN exam e ON c.exam_id = e.id
    JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE q FROM exam_question q JOIN exam e ON q.exam_id = e.id
    JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE en FROM exam_enrollment en JOIN exam e ON en.exam_id = e.id
    JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE es FROM exam_session es JOIN exam e ON es.exam_id = e.id
    JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
  DELETE e FROM exam e JOIN user u ON e.owner_id = u.id WHERE u.username = 'demo.teacher';
" >/dev/null

teacher() {
  local method=$1 path=$2 body=${3:-}
  if [[ -n "$body" ]]; then
    curl -fsS -X "$method" "${BASE_URL}${path}" -H "Authorization: Bearer ${teacher_token}" \
      -H 'Content-Type: application/json' -d "$body"
  else
    curl -fsS -X "$method" "${BASE_URL}${path}" -H "Authorization: Bearer ${teacher_token}"
  fi
}

student() {
  local token=$1 method=$2 path=$3 body=${4:-}
  if [[ -n "$body" ]]; then
    curl -fsS -X "$method" "${BASE_URL}${path}" -H "Authorization: Bearer ${token}" \
      -H 'Content-Type: application/json' -d "$body"
  else
    curl -fsS -X "$method" "${BASE_URL}${path}" -H "Authorization: Bearer ${token}"
  fi
}

start_iso=$(date -u -d '10 minutes ago' +%Y-%m-%dT%H:%M:%S)
close_iso=$(date -u -d '3 hours' +%Y-%m-%dT%H:%M:%S)
tomorrow_iso=$(date -u -d '1 day' +%Y-%m-%dT%H:%M:%S)
tomorrow_end_iso=$(date -u -d '1 day 2 hours' +%Y-%m-%dT%H:%M:%S)

echo "Creating L1 demo exam…"
l1=$(teacher POST /api/teacher/exams '{"title":"Demo · Java fundamentals","type":"L1_CODING"}')
l1_id=$(printf '%s' "$l1" | jq -er '.id')
teacher PUT "/api/teacher/exams/${l1_id}" '{"title":"Demo · Java fundamentals","type":"L1_CODING","durationMinutes":45,"groupName":"","description":"A short coding paper covering loops, strings and arrays.","instructions":"Save often. You can revisit any question until you submit it."}' >/dev/null

add_question() {
  local title=$1 points=$2 statement=$3 starter=$4 tests=$5
  teacher POST "/api/teacher/exams/${l1_id}/questions" "$(jq -cn \
    --arg title "$title" --arg statement "$statement" --arg starter "$starter" \
    --argjson points "$points" --argjson tests "$tests" \
    '{title:$title,points:$points,timeLimitSeconds:2,statement:$statement,starterCode:$starter,allowedLanguages:["JAVA","PHP"],tests:$tests}')" >/dev/null
}

add_question "Sum of an array" 10 "Read n integers and print their sum.\n\nInput: the first line contains n, the second line contains n integers.\nOutput: one integer." \
  $'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // your code here\n    }\n}' \
  '[{"input":"3\n1 2 3","expectedOutput":"6","hidden":false},{"input":"2\n-4 10","expectedOutput":"6","hidden":true}]'
add_question "Reverse a word" 10 "Print the characters of the given word in reverse order.\n\nInput: one lowercase word.\nOutput: the reversed word." \
  $'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // your code here\n    }\n}' \
  '[{"input":"supnum","expectedOutput":"munpus","hidden":false},{"input":"a","expectedOutput":"a","hidden":false}]'
add_question "Count vowels" 15 "Count how many vowels (a, e, i, o, u) appear in a sentence.\n\nInput: one line of text.\nOutput: the number of vowels." \
  $'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        // your code here\n    }\n}' \
  '[{"input":"hello world","expectedOutput":"3","hidden":false}]'

teacher PUT "/api/teacher/exams/${l1_id}/schedule" "$(jq -cn --arg start "$start_iso" --arg end "$close_iso" \
  --arg s1 "$student_id" --arg s2 "$student2_id" \
  '{startTime:$start,endTime:$end,durationMinutes:45,groupName:"",studentIds:[$s1,$s2],allowResume:true,showClassAverage:true,monitoringEnabled:true}')" >/dev/null
teacher POST "/api/teacher/exams/${l1_id}/publish" >/dev/null

echo "Creating L2 demo exam…"
l2=$(teacher POST /api/teacher/exams '{"title":"Demo · Web capture lab","type":"L2_CTF"}')
l2_id=$(printf '%s' "$l2" | jq -er '.id')
teacher PUT "/api/teacher/exams/${l2_id}" '{"title":"Demo · Web capture lab","type":"L2_CTF","durationMinutes":60,"groupName":"","description":"Three benign flag challenges using the simulated lab.","instructions":"Submit the flag exactly as shown. Hints cost points."}' >/dev/null

add_challenge() {
  local title=$1 points=$2 category=$3 difficulty=$4 description=$5 flag=$6 hints=$7
  teacher POST "/api/teacher/exams/${l2_id}/challenges" "$(jq -cn \
    --arg title "$title" --argjson points "$points" --arg category "$category" --arg difficulty "$difficulty" \
    --arg description "$description" --arg flag "$flag" --argjson hints "$hints" \
    '{title:$title,description:$description,points:$points,category:$category,difficulty:$difficulty,flag:$flag,caseSensitive:true,maxAttempts:5,labTemplate:"web-basic",labPort:8080,hints:$hints}')" >/dev/null
}

add_challenge "View the source" 100 "Web" "Easy" "The demo page hides its flag in an HTML comment. Inspect the page source in the simulated lab." \
  "SUPNUM{view_source_demo}" '[{"text":"Comments are not visible in the rendered page.","cost":0}]'
add_challenge "A predictable cookie" 150 "Web" "Medium" "The demo application trusts a cookie value. Change it to admin and read the flag." \
  "SUPNUM{cookie_admin_demo}" '[{"text":"The cookie is called role.","cost":10},{"text":"Try the value admin.","cost":20}]'
add_challenge "Decode the banner" 200 "Crypto" "Medium" "A base64 banner in the lab login page decodes to the flag." \
  "SUPNUM{base64_demo_flag}" '[{"text":"Use your language standard library to decode base64.","cost":15}]'

teacher PUT "/api/teacher/exams/${l2_id}/schedule" "$(jq -cn --arg start "$start_iso" --arg end "$close_iso" \
  --arg s1 "$student_id" --arg s2 "$student2_id" \
  '{startTime:$start,endTime:$end,durationMinutes:60,groupName:"",studentIds:[$s1,$s2],allowResume:true,showClassAverage:true,monitoringEnabled:true}')" >/dev/null
teacher POST "/api/teacher/exams/${l2_id}/publish" >/dev/null

echo "Creating an upcoming and a draft exam for dashboard states…"
upcoming=$(teacher POST /api/teacher/exams '{"title":"Demo · SQL revision","type":"L1_CODING"}')
upcoming_id=$(printf '%s' "$upcoming" | jq -er '.id')
teacher POST "/api/teacher/exams/${upcoming_id}/questions" '{"title":"Select the passing rows","points":10,"timeLimitSeconds":2,"statement":"Write a query that returns the names of students with a score of 50 or more.","starterCode":"SELECT ...","allowedLanguages":["JAVA","PHP"],"tests":[]}' >/dev/null
teacher PUT "/api/teacher/exams/${upcoming_id}/schedule" "$(jq -cn --arg start "$tomorrow_iso" --arg end "$tomorrow_end_iso" \
  '{startTime:$start,endTime:$end,durationMinutes:45,groupName:"",studentIds:[],allowResume:true,showClassAverage:true,monitoringEnabled:false}')" >/dev/null
teacher POST "/api/teacher/exams/${upcoming_id}/publish" >/dev/null
teacher POST /api/teacher/exams '{"title":"Demo · Draft networking paper","type":"L2_CTF"}' >/dev/null

echo "Completing a demo attempt for Demo Student…"
session=$(student "$student_token" POST "/api/student/exams/${l1_id}/start" | jq -er '.sessionId')
view=$(student "$student_token" GET "/api/student/sessions/${session}")
question_ids=($(printf '%s' "$view" | jq -r '.questions[].id'))
codes=(
  $'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        Scanner sc = new Scanner(System.in);\n        int n = sc.nextInt();\n        long total = 0;\n        for (int i = 0; i < n; i++) total += sc.nextInt();\n        System.out.println(total);\n    }\n}'
  $'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        String word = new Scanner(System.in).next();\n        System.out.println(new StringBuilder(word).reverse());\n    }\n}'
  $'import java.util.*;\n\npublic class Main {\n    public static void main(String[] args) {\n        String line = new Scanner(System.in).nextLine();\n        int count = 0;\n        for (char c : line.toCharArray()) if ("aeiou".indexOf(Character.toLowerCase(c)) >= 0) count++;\n        System.out.println(count);\n    }\n}'
)
for index in "${!question_ids[@]}"; do
  qid=${question_ids[$index]}
  student "$student_token" PUT "/api/student/sessions/${session}/answers/${qid}" "$(jq -cn --arg code "${codes[$index]}" '{code:$code,language:"JAVA"}')" >/dev/null
  student "$student_token" POST "/api/student/sessions/${session}/answers/${qid}/submit" >/dev/null
done
student "$student_token" POST "/api/student/sessions/${session}/finish" >/dev/null

echo "Completing the L2 demo attempt…"
l2_session=$(student "$student_token" POST "/api/student/exams/${l2_id}/start" | jq -er '.sessionId')
l2_view=$(student "$student_token" GET "/api/student/sessions/${l2_session}")
challenge_id=$(printf '%s' "$l2_view" | jq -er '.challenges[0].id')
student "$student_token" POST "/api/student/sessions/${l2_session}/challenges/${challenge_id}/flag" '{"flag":"SUPNUM{not_the_flag}"}' >/dev/null || true
student "$student_token" POST "/api/student/sessions/${l2_session}/challenges/${challenge_id}/flag" '{"flag":"SUPNUM{view_source_demo}"}' >/dev/null
hint_id=$(printf '%s' "$l2_view" | jq -er '.challenges[0].hints[0].id')
student "$student_token" POST "/api/student/sessions/${l2_session}/challenges/${challenge_id}/hints/${hint_id}" >/dev/null
student "$student_token" POST "/api/student/sessions/${l2_session}/finish" >/dev/null

echo "Leaving Demo Student Two mid-exam for live/grading states…"
second_session=$(student "$student2_token" POST "/api/student/exams/${l1_id}/start" | jq -er '.sessionId')
second_view=$(student "$student2_token" GET "/api/student/sessions/${second_session}")
second_question=$(printf '%s' "$second_view" | jq -er '.questions[0].id')
student "$student2_token" PUT "/api/student/sessions/${second_session}/answers/${second_question}" '{"code":"public class Main { /* draft */ }","language":"JAVA"}' >/dev/null

echo "Grading Demo Student's L1 paper and releasing results…"
submission_row=$(teacher GET "/api/teacher/exams/${l1_id}/submissions" | jq -c --arg sid "$session" '.[] | select(.sessionId==$sid)')
student_session=$(printf '%s' "$submission_row" | jq -er '.sessionId')
detail=$(teacher GET "/api/teacher/exams/${l1_id}/submissions/${student_session}")
grades=$(printf '%s' "$detail" | jq -c '{answers:[.items[] | {questionId:.itemId,score:.maxScore,feedback:"Correct and clearly written."}]}')
teacher PUT "/api/teacher/exams/${l1_id}/submissions/${student_session}/grade" "$grades" >/dev/null
teacher POST "/api/teacher/exams/${l1_id}/release-results" >/dev/null
teacher POST "/api/teacher/exams/${l2_id}/release-results" >/dev/null

echo
echo "Demo data ready."
echo "  Sign in as demo.teacher / ${DEMO_PASSWORD}"
echo "  Sign in as demo.student / ${DEMO_PASSWORD}"
echo "  Sign in as demo.student2 / ${DEMO_PASSWORD}"
echo "  Sign in as demo.admin / ${DEMO_PASSWORD}"
echo "  L1 exam: ${l1_id}"
echo "  L2 exam: ${l2_id}"
echo "  Upcoming exam: ${upcoming_id}"
