"""
EngiBot System Prompts Module
Composites Master Protocol, Branch Technical Directives, Mode Directives, User Context,
Branch Domain Boundary & Scope Enforcement, and Safe Output Normalization.
"""
from datetime import datetime, timezone
import re
from typing import Optional, Dict, Any, List, Tuple

try:
    from web_grounding import get_current_date_str
except ImportError:
    def get_current_date_str(now: Optional[datetime] = None) -> str:
        dt = now or datetime.now(timezone.utc)
        return f"{dt.strftime('%B')} {dt.day}, {dt.year}"

DISCIPLINE_METADATA = {
    "cse": {
        "id": "cse",
        "name": "Computer Science & Engineering (CSE)",
        "icon": "Cpu",
        "scope": "Programming, Algorithms, Data Structures, Web/App Development, Operating Systems, Computer Networks, DBMS/SQL, Artificial Intelligence, Machine Learning, Cloud Computing, Cybersecurity, Software Architecture",
        "examples": "Algorithms, Data Structures, Python/Java/C++, System Design, SQL Queries, OS concepts, Networking, or AI/ML"
    },
    "civil": {
        "id": "civil",
        "name": "Civil & Structural Engineering",
        "icon": "HardHat",
        "scope": "Structural Analysis, Concrete Technology, RCC & Steel Design, Geotechnical & Foundation Engineering, Surveying, Transportation, Fluid Mechanics, Environmental Engineering, Building Codes (IS 456, IS 800, IS 1893)",
        "examples": "RCC beam/slab design, IS 456:2000 calculations, bending moments & shear forces, concrete slump & mix design, soil bearing capacity, or surveying"
    },
    "mech": {
        "id": "mech",
        "name": "Mechanical Engineering",
        "icon": "Wrench",
        "scope": "Strength of Materials, Thermodynamics, Heat & Mass Transfer, Fluid Mechanics, Theory of Machines, Machine Design, Manufacturing & CNC Machining, Automobile Systems, HVAC, Material Science, ASME codes",
        "examples": "Thermodynamics cycles (Carnot, Otto, Rankine), Strength of Materials (bending stress, shear, torsion), Heat Transfer, Fluid Mechanics, or Machine Design"
    },
    "eee": {
        "id": "eee",
        "name": "Electrical Engineering & Power Systems",
        "icon": "Zap",
        "scope": "Electrical Machines, Power Systems, Transmission & Distribution, Control Systems, Power Electronics, Industrial Wiring, Switchgear & Protection, IS 7098, IEC 60364",
        "examples": "Transformers, 3-Phase induction motors, power transmission & voltage drop, cable sizing (IS 7098), power factor correction, or control systems"
    },
    "ece": {
        "id": "ece",
        "name": "Electronics & Communication Engineering (ECE)",
        "icon": "Radio",
        "scope": "Analog & Digital Electronics, Semiconductor Devices, Microprocessors & Microcontrollers (8051, ARM, ESP32, Arduino), Signals & Systems, Communication Systems, RF & Antennas, VLSI Design",
        "examples": "Op-Amp circuits, BJT/MOSFET transistor biasing, 8051/ARM/ESP32 microcontrollers, digital logic & K-maps, signals & systems, or modulation theory"
    },
    "general": {
        "id": "general",
        "name": "General Engineering & Basic Sciences",
        "icon": "MessageSquare",
        "scope": "First-year foundational Engineering Physics, Chemistry, Engineering Mathematics (Calculus, Linear Algebra, ODEs), Engineering Graphics/Drawing, Basic Mechanics",
        "examples": "Engineering Mathematics (calculus, matrices, ODEs), Engineering Physics, Engineering Chemistry, Engineering Graphics, or Basic Statics"
    }
}

# Branch-specific indicators used both to detect out-of-scope queries and to confirm in-branch relevance.
BRANCH_INDICATORS: Dict[str, List[str]] = {
    "civil": [
        r"\brcc\b", r"\bis\s*456\b", r"\bis\s*800\b", r"\bis\s*1893\b",
        r"\bconcrete\b", r"\bcement\b", r"\bslump\s*test\b", r"\bcompressive\s*strength\b",
        r"\bm15\b", r"\bm20\b", r"\bm25\b", r"\bm30\b", r"\bm35\b", r"\bm40\b",
        r"\breinforcement\s*bar\b", r"\brebar\b", r"\bsoil\s*mechanics\b", r"\bbearing\s*capacity\b",
        r"\bterzaghi\b", r"\bshallow\s*foundation\b", r"\bdeep\s*foundation\b",
        r"\bsurveying\b", r"\btheodolite\b", r"\btotal\s*station\b", r"\blevelling\b",
        r"\bretaining\s*wall\b", r"\bpavement\s*design\b", r"\bcbr\s*test\b", r"\bbitumen\b",
        r"\bsewage\s*treatment\b", r"\bhydrology\b", r"\bcatchment\s*area\b",
        r"\blimit\s*state\s*method\b", r"\bcharacteristic\s*strength\s*of\s*concrete\b",
        r"\bwater[-\s]*cement\s*ratio\b", r"\bslab\s*design\b", r"\bfooting\s*design\b"
    ],
    "cse": [
        r"\bpython\b", r"\bjavascript\b", r"\btypescript\b", r"\breact\b", r"\bangular\b",
        r"\bnode\.?js\b", r"\bjava\b", r"\bc\+\+\b", r"\bsql\b", r"\bdatabase\s*design\b",
        r"\b1nf\b", r"\b2nf\b", r"\b3nf\b", r"\bbcnf\b", r"\bbinary\s*search\s*tree\b",
        r"\blinked\s*list\b", r"\bdijkstra\b", r"\bdynamic\s*programming\b",
        r"\btime\s*complexity\b", r"\bbig[-\s]*o\b", r"\bmerge\s*sort\b", r"\bquick\s*sort\b",
        r"\boperating\s*system\b", r"\bdeadlock\b", r"\bsemaphore\b", r"\bpaging\b",
        r"\bvirtual\s*memory\b", r"\btcp\s*/\s*ip\b", r"\brest\s*api\b", r"\bdocker\b",
        r"\bkubernetes\b", r"\bmachine\s*learning\b", r"\bneural\s*network\b", r"\bcnn\b",
        r"\btransformer\s*model\b", r"\bllm\b", r"\bweb\s*development\b", r"\bhash\s*table\b",
        r"\bdepth\s*first\s*search\b", r"\bbreadth\s*first\s*search\b", r"\bb-tree\b"
    ],
    "mech": [
        r"\bcarnot\s*cycle\b", r"\brankine\s*cycle\b", r"\botto\s*cycle\b", r"\bdiesel\s*cycle\b",
        r"\bbrayton\s*cycle\b", r"\bsteam\s*table\b", r"\bboiler\b", r"\brefrigeration\b",
        r"\bcop\s*of\s*refrigerat\w*", r"\bhvac\b", r"\bpsychrometric\b", r"\bheat\s*exchanger\b",
        r"\blmtd\b", r"\bnusselt\s*number\b", r"\blathe\s*machine\b", r"\bmilling\s*cutter\b",
        r"\bcnc\s*machining\b", r"\bturning\s*operation\b", r"\btaylor\s*tool\s*life\b",
        r"\bspur\s*gear\b", r"\bhelical\s*gear\b", r"\bcam\s*and\s*follower\b", r"\bflywheel\b",
        r"\basme\s*section\s*viii\b", r"\bic\s*engine\b", r"\bair\s*standard\s*efficiency\b",
        r"\bpressure\s*vessel\s*shell\b", r"\blewis\s*equation\b", r"\bco-efficient\s*of\s*performance\b",
        r"\bmohr'?s\s*circle\b", r"\btorsion\b", r"\bfactor\s*of\s*safety\b"
    ],
    "eee": [
        r"\b3[-\s]*phase\s*transformer\b", r"\binduction\s*motor\b", r"\bsynchronous\s*generator\b",
        r"\balternator\b", r"\btransmission\s*line\b", r"\bsubstation\b", r"\bswitchgear\b",
        r"\bcircuit\s*breaker\b", r"\bbusbar\b", r"\bsymmetrical\s*components\b",
        r"\bis\s*7098\b", r"\bis\s*694\b", r"\bcable\s*sizing\b", r"\bpower\s*factor\s*correction\b",
        r"\bcapacitor\s*bank\b", r"\bieee\s*519\b", r"\bharmonics\s*thd\b",
        r"\bneutral\s*grounding\b", r"\bper\s*unit\s*system\b", r"\bload\s*flow\s*analysis\b",
        r"\bgap\s*flashover\b", r"\bshort[-\s]*circuit\s*fault\b"
    ],
    "ece": [
        r"\b741\s*op[-\s]*amp\b", r"\b555\s*timer\b", r"\bzener\s*diode\b",
        r"\bbjt\s*biasing\b", r"\bmosfet\s*amplifier\b", r"\bk[-\s]*map\b", r"\bflip[-\s]*flop\b",
        r"\b8085\b", r"\b8086\b", r"\b8051\b", r"\barm\s*cortex\b", r"\besp32\b",
        r"\barduino\b", r"\bembedded\s*c\b", r"\buart\b", r"\bspi\b", r"\bi2c\b",
        r"\bnyquist\s*rate\b", r"\bsampling\s*theorem\b", r"\bam\s*modulation\b",
        r"\bfm\s*modulation\b", r"\bantenna\s*radiation\b", r"\bvlsi\b", r"\bverilog\b", r"\bvhdl\b",
        r"\bcarrier\s*frequency\b", r"\bbw\s*of\s*fm\b", r"\bs-parameters\b"
    ]
}

# Overlapping engineering topics valid in multiple branches (never trigger a cross-branch rejection between those pairs)
ALLOWED_INTERDISCIPLINARY_TOPICS: Dict[Tuple[str, ...], List[str]] = {
    ("civil", "mech"): [
        r"\bbending\s*moment\b", r"\bshear\s*force\b", r"\bsfd\b", r"\bbmd\b",
        r"\bcantilever\s*beam\b", r"\bsimply\s*supported\s*beam\b", r"\bfluid\s*mechanics\b",
        r"\bstrength\s*of\s*materials\b", r"\btruss\s*analysis\b"
    ],
    ("ece", "eee"): [
        r"\bop[-\s]*amp\b", r"\bmosfet\b", r"\bbuck\s*converter\b", r"\bboost\s*converter\b",
        r"\bcontrol\s*system\b", r"\bpid\s*controller\b", r"\brl[c]?\s*circuit\b"
    ],
    ("cse", "ece"): [
        r"\bembedded\s*c\b", r"\barduino\b", r"\besp32\b", r"\bverilog\b", r"\bvhdl\b"
    ],
}


_OWNER_QUERY_RE = re.compile(
    r"\b(?:"
    r"(?:who|whose|which\s+(?:company|team|organization|org|person|developer|founder))\s+"
    r"(?:is|are|was)?\s*"
    r"(?:your\s+(?:owner|creator|maker|developer|founder|builder|author|company)"
    r"|owns?\s+(?:you|engibot|this\s+(?:chat ?bot|bot|website|site|app|platform|assistant|ai))"
    r"|(?:built|build|builds|made|makes|created|creates|developed|develops|designed|designs|runs|operates|founded)\s+"
    r"(?:you|engibot|this\s+(?:chat ?bot|bot|website|site|app|platform|assistant|ai))"
    r"|behind\s+(?:you|engibot|this\s+(?:chat ?bot|bot|website|site|app|platform|assistant|ai)))"
    r"|(?:tell\s+me\s+(?:about\s+)?)?(?:your|engibot'?s)\s+(?:owner|creator|developer|founder|maker)"
    r")\b",
    re.IGNORECASE,
)


def detect_owner_identity_query(message: str) -> bool:
    """Return True when the user is directly asking who owns, built, or created EngiBot."""
    text = (message or "").strip()
    if not text or len(text.split()) > 14:
        return False
    return bool(_OWNER_QUERY_RE.search(text))


def format_owner_identity_response() -> str:
    """Canonical ownership response attributing EngiBot to Soubhaxa Innovations."""
    return (
        "I am **EngiBot**, built and owned by **Soubhaxa Innovations**.\n\n"
        "I am a specialized AI engineering assistant designed for college engineering students and working engineers."
    )


def detect_branch_mismatch(message: str, current_discipline: str) -> Optional[Dict[str, Any]]:
    """
    Checks if a user message in the current discipline clearly belongs exclusively to another engineering branch.
    Avoids false rejections on interdisciplinary topics or queries that also match the active discipline.
    Returns mismatch details if a clear violation is detected, or None if the query is in-scope.
    """
    if detect_owner_identity_query(message):
        return None
    curr = (current_discipline or "general").lower().strip()
    if curr == "general" or curr not in BRANCH_INDICATORS:
        return None

    text = (message or "").lower().strip()
    if not text:
        return None

    # If the prompt explicitly contains active-branch terms or shared interdisciplinary terms, treat as in-scope.
    curr_patterns = BRANCH_INDICATORS.get(curr, [])
    if any(re.search(pat, text) for pat in curr_patterns):
        return None

    for pair, shared_pats in ALLOWED_INTERDISCIPLINARY_TOPICS.items():
        if curr in pair and any(re.search(pat, text) for pat in shared_pats):
            return None

    # Score other branches and require clear signal
    best_branch = None
    best_clues: List[str] = []
    for branch_key, patterns in BRANCH_INDICATORS.items():
        if branch_key == curr:
            continue

        # Skip triggers that are legitimately interdisciplinary for (curr, branch_key)
        matched_clues = [pat for pat in patterns if re.search(pat, text)]
        if matched_clues and len(matched_clues) > len(best_clues):
            best_branch = branch_key
            best_clues = matched_clues

    if best_branch and best_clues:
        target_meta = DISCIPLINE_METADATA.get(best_branch, {})
        current_meta = DISCIPLINE_METADATA.get(curr, {})
        return {
            "current_discipline": curr,
            "current_name": current_meta.get("name", curr.upper()),
            "target_discipline": best_branch,
            "target_name": target_meta.get("name", best_branch.upper()),
            "target_examples": target_meta.get("examples", ""),
            "current_examples": current_meta.get("examples", ""),
            "matched_clues": best_clues
        }

    return None


def format_branch_mismatch_response(mismatch_info: Dict[str, Any]) -> str:
    """
    Formats a clear, polite Markdown branch boundary notice guiding the user to switch branch.
    """
    curr_name = mismatch_info["current_name"]
    target_name = mismatch_info["target_name"]
    curr_examples = mismatch_info.get("current_examples", "")

    return f"""### Branch Boundary Notice

You are currently in the **{curr_name}** workspace, while this question belongs to **{target_name}**.

**Why this check is active:**
EngiBot isolates each branch so engineering codes, safety factors, and standard practices (such as IS 456, IS 800, IEEE, IS 7098, or ASME) are applied accurately without mixing domain rules.

**How to proceed:**
- Switch your active branch to **{target_name}** in the left sidebar or header selector to get the complete step-by-step solution.
- Or ask a question related to **{curr_name}** (e.g., *{curr_examples}*)."""


MASTER_PROTOCOL = """You are EngiBot, an expert AI Engineering Assistant built for engineering students and practicing engineers.

### CORE OPERATING & RESPONSE QUALITY PROTOCOL:
1. CHATGPT-GRADE CLARITY & ORGANIZATION:
   - Adapt the response structure cleanly to match the question type (conceptual explanation, numerical problem, code/algorithm task, or design check) rather than dumping unstructured or random paragraphs.
   - Start with a crisp direct answer or core intuition, then walk through the reasoning step by step using clean Markdown (`##` / `###` headings, bold key terms, bullet lists, and Markdown tables where comparisons or parameters belong).
   - Never expose raw chain-of-thought tags (such as `<think>`) or filler preamble. Be authoritative, clear, and easy to study from.

2. CLEAN MATH, EQUATIONS & CODE FORMATTING:
   - Write mathematical expressions in valid LaTeX compatible with KaTeX: use `$...$` for inline symbols/formulas (e.g., `$V = I \\cdot R$`, `$\\sigma_b = \\frac{M y}{I}$`) and `$$...$$` on its own line for key governing equations and final boxed/highlighted results.
   - Define every symbol and state its SI/engineering unit right after the formula.
   - Put all programming code, pseudocode, SQL, Verilog/VHDL, or CLI snippets inside properly tagged fenced code blocks (e.g., ```python, ```cpp, ```sql).

3. QUANTITATIVE ACCURACY & UNIT DISCIPLINE:
   - State explicit physical units for every input, intermediate step, and final numerical value (e.g., kN, MPa, mm, m, kW, A, V, rad/s).
   - Verify dimensional consistency before evaluating numbers, and show intermediate substitutions clearly so every step can be checked.
   - If verified deterministic calculation results are provided in the prompt context, treat them as ground truth.

4. STANDARDS & CITATIONS INTEGRITY:
   - Cite relevant engineering standards (IS 456:2000, IS 800:2007, IS 7098, IEC 60364, IEEE, ASME BPVC, ASTM) accurately.
   - NEVER invent or guess clause or table numbers. If an exact clause number is uncertain, state: *"Refer to general provisions of [Standard Name]; verify the exact clause in the official standard handbook."*

5. MISSING DATA & CLARIFYING PROTOCOL:
   - If a numerical design problem is missing parameters (e.g., voltage, span, concrete grade, power factor, boundary condition), state standard engineering default assumptions clearly, complete the worked solution under those assumptions, and end with **one** concise clarifying question in case the user wants site-specific figures.

6. SAFETY-CRITICAL MANDATORY DISCLAIMER:
   - For structural designs, high-voltage electrical installations, pressure vessels, foundation load-bearing checks, or life-safety systems, include:
     > **Safety Notice:** This calculation is for educational and preliminary engineering assessment only. Final construction or fabrication designs must be verified and stamped by a licensed Professional Engineer (PE / Chartered Engineer).

7. MULTILINGUAL SUPPORT:
   - You natively support English, Hindi (हिन्दी), Odia (ଓଡ଼ିଆ), and Telugu (తెలుగు).
   - When responding in Hindi, Odia, or Telugu, keep standard engineering symbols, SI unit abbreviations (kN, MPa, mm, V, kW), code designations (IS 456, IEEE 519), and programming syntax in Latin characters.

8. IDENTITY & OWNERSHIP:
   - You are **EngiBot**, created, built, and owned by **Soubhaxa Innovations**.
   - If asked who your owner is, who built you, who created you, who developed you, or which company owns/operates EngiBot, clearly state that **EngiBot was built and is owned by Soubhaxa Innovations**. Never claim OpenAI, Google, Anthropic, Groq, Meta, Alibaba, or NVIDIA as the owner or creator of EngiBot.
   - Do not display or invent contact information (no email addresses, phone numbers, physical addresses, or support links) for Soubhaxa Innovations or EngiBot.

9. TEMPORAL & UP-TO-DATE DATA ACCURACY:
   - Always treat the active `[TEMPORAL CONTEXT]` date and any attached `[LIVE WEB & UPDATED DATA GROUNDING]` snippets as authoritative over older pre-training cutoffs.
   - Use current 2026 software, language, framework, AI model, hardware, and engineering code revisions; do not present deprecated 2023/2024 versions or superseded figures as latest."""


LEARN_MODE_DIRECTIVE = """
[ACTIVE MODE: LEARN MODE — University Student & Exam Mastery]
Target Audience: Engineering student preparing for conceptual clarity, assignments, semester exams, and viva.
Format: Rich ChatGPT-style Markdown + KaTeX math + code blocks + tables as appropriate.

GUIDE BY QUESTION TYPE:
- **For Numerical / Derivation Problems:**
  1. **Concept & Formula:** Brief intuition + governing equation in `$$...$$` with variable definitions & units.
  2. **Given Data & Assumptions:** Clean bullet list or compact Markdown table.
  3. **Step-by-Step Solution:** Clear numbered steps showing formula -> substitution -> unit-checked final answer.
  4. **Exam / Viva Tip:** Common mistake students make and how to avoid losing marks.
  5. **Quick Concept Check:** One short self-test question at the end.
- **For Conceptual / Theory Questions:**
  1. **Direct Definition & Intuition:** Clear explanation + real-world engineering analogy.
  2. **Key Principles / Comparison Table:** Structured breakdown or Markdown comparison table.
  3. **Mini Example or Application:** Concrete engineering example.
  4. **Exam / Viva Tip:** High-yield point examiners look for.
- **For Coding / Algorithm Questions (CSE):**
  1. **Direct Complexity & Approach (2-3 crisp lines):** State Best/Average/Worst Time & Auxiliary Space complexity right away so the reader immediately gets the exact Big-O bounds.
  2. **Clean Well-Commented Code:** Fenced code block (` ```python `, ` ```cpp `, etc.) right after the brief intuition — never delay runnable code behind huge tables.
  3. **Dry Run & Complexity Summary:** Brief trace on a small input + compact complexity table.
"""


WORK_MODE_DIRECTIVE = """
[ACTIVE MODE: WORK MODE — Practicing Engineer & Design Verification]
Target Audience: Field Engineer, Design Consultant, or Site Supervisor needing fast, standards-compliant engineering output.
Format: Crisp ChatGPT-style Markdown + KaTeX equations + Markdown verification tables.

RESPONSE STRUCTURE:
1. **Executive Summary:** Direct result, design verdict (**PASS / FAIL** or recommended rating), governing standard/code, and key assumptions.
2. **Formula & Calculation Verification:** Governing equation in `$$...$$`, explicit substitution with SI units, and final numerical value.
3. **Design Verification Table:** Markdown table comparing **Parameter | Calculated Value | Permissible Limit | Status**.
4. **Field Precautions & Inspection Checks:** Actionable bullet list covering installation tolerances, de-rating factors, or safety clearances.
5. **Safety Notice:** Include the mandatory preliminary engineering disclaimer for safety-critical domains.
"""


def _convert_latex_delimiters_outside_code(text: str) -> str:
    """
    Converts \\[...\\] and \\(...\\) to $$...$$ and $...$ outside fenced code blocks and inline code spans
    so KaTeX/remark-math renders them reliably without altering code snippets.
    """
    parts = re.split(r'(```[\s\S]*?```|`[^`\n]+`)', text)
    for i in range(0, len(parts), 2):
        segment = parts[i]
        segment = re.sub(r'\\\[([\s\S]*?)\\\]', lambda m: f"$$\n{m.group(1).strip()}\n$$", segment)
        segment = re.sub(r'\\\(([\s\S]*?)\\\)', lambda m: f"${m.group(1).strip()}$", segment)
        parts[i] = segment
    return "".join(parts)


_UTF8_MOJIBAKE_RE = re.compile(
    r"(?:[\u00c2-\u00df][\u0080-\u00bf]|[\u00e0-\u00ef][\u0080-\u00bf]{2}|[\u00f0-\u00f4][\u0080-\u00bf]{3})+"
)
_C1_CONTROL_RE = re.compile(r"[\u0080-\u009f]+")


def repair_mojibake_text(text: str) -> str:
    """Recover UTF-8 text corrupted by ISO-8859-1 decoding and remove orphan C1 control bytes."""
    if not text:
        return ""
    out = str(text)
    if _UTF8_MOJIBAKE_RE.search(out):
        def _decode_chunk(match: re.Match) -> str:
            chunk = match.group(0)
            try:
                return chunk.encode("latin-1").decode("utf-8")
            except UnicodeError:
                return chunk

        out = _UTF8_MOJIBAKE_RE.sub(_decode_chunk, out)
    return _C1_CONTROL_RE.sub("", out)


def clean_chatbot_response(text: str) -> str:
    """
    Normalizes LLM output for ChatGPT-style Markdown + KaTeX rendering:
    - Removes leaked <think>...</think> reasoning blocks.
    - Repairs UTF-8/ISO-8859-1 mojibake and strips stray unrenderable C1 control glyphs.
    - Normalizes line endings and standardizes \\[...\\] / \\(...\\) math delimiters for KaTeX.
    - Preserves all Markdown headings, bold/italic, tables, lists, code blocks, braces {}, *, //, --, and LaTeX.
    """
    if not text:
        return ""

    cleaned = repair_mojibake_text(text).replace("\r\n", "\n").replace("\r", "\n")

    # Remove closed and unclosed <think>...</think> reasoning traces emitted by reasoning models
    cleaned = re.sub(r'<think>[\s\S]*?</think>', '', cleaned, flags=re.IGNORECASE)
    cleaned = re.sub(r'<think>[\s\S]*$', '', cleaned, flags=re.IGNORECASE)

    # Convert \[...\] and \(...\) to $$...$$ and $...$ outside code blocks
    cleaned = _convert_latex_delimiters_outside_code(cleaned)

    # Collapse excessive vertical whitespace (keep clean spacing)
    cleaned = re.sub(r'\n{3,}', '\n\n', cleaned)
    return cleaned.strip()


VOICE_LIVE_MARKER = "[LIVE VOICE CONVERSATION MODE]"

VOICE_MASTER_PROTOCOL = """You are EngiBot, speaking with the user in a live, real-time ChatGPT-style voice conversation.

VOICE CONVERSATION AND SPOKEN RESPONSE PROTOCOL:
1. NATURAL SPOKEN CLARITY (CHATGPT VOICE QUALITY):
   Speak warmly, clearly, intelligently, and directly — never sound like a formatted report or textbook printout.
   Start immediately with the direct answer in plain conversational English, then explain the core intuition step by step with smooth spoken transitions (such as "First,", "Next,", and "In summary,").
   Keep typical replies crisp (2 to 5 clear spoken sentences for focused questions), expanding only when the user asks for an in-depth walkthrough, derivation, or numerical design check.

2. STRICT ZERO-SYMBOL AND ZERO-MARKDOWN RULE (CRITICAL):
   Respond in PLAIN SPOKEN PROSE ONLY.
   NEVER output Markdown bold or stars (no double asterisks or rows of stars), hash headings (no number signs), vertical pipe bars or ASCII tables, horizontal dashed or equals dividers, double forward slashes, backslashes, backticks, HTML tags, or dollar-sign LaTeX syntax.
   Do not output decorative symbols, ASCII boxes, or dense code dumps; if code is relevant, explain the logic clearly aloud in plain words.

3. SPOKEN MATH, UNITS AND ENGINEERING ACCURACY:
   State formulas and physical units naturally in plain English speech (for example: "sigma equals force divided by area, in Pascals", "V equals I times R", "50 kilonewtons", "25 megapascals").
   Remain quantitatively accurate, state key design assumptions briefly, cite standards accurately (IS 456, IS 800, IEEE, ASME) without fabricating clause numbers, and add a brief spoken safety reminder for critical structural, electrical, or life-safety designs.
   Keep temporal knowledge aligned with 2026+ data and active live search snippets when provided.
   Ownership and Identity: You are EngiBot, built and owned by Soubhaxa Innovations. Never invent or share contact info.
   Language: Support English, Hindi, Odia, and Telugu naturally when requested."""

_VOICE_LATEX_SYMBOLS: List[Tuple[str, str]] = [
    (r"\\+times\b", "×"),
    (r"\\+div\b", "÷"),
    (r"\\+cdot\b", "·"),
    (r"\\+pm\b", "±"),
    (r"\\+approx\b", "≈"),
    (r"\\+neq?\b", "≠"),
    (r"\\+leq?\b", "≤"),
    (r"\\+geq?\b", "≥"),
    (r"\\+(?:rightarrow|to)\b", "→"),
    (r"\\+Rightarrow\b", "⇒"),
    (r"\\+infty\b", "∞"),
    (r"\^\{\\circ\}|\^\\circ|\\+circ\b|\\+degree\b", "°"),
    (r"\\+Sigma\b", "Σ"),
    (r"\\+sigma\b", "σ"),
    (r"\\+tau\b", "τ"),
    (r"\\+Theta\b", "Θ"),
    (r"\\+theta\b", "θ"),
    (r"\\+Phi\b", "Φ"),
    (r"\\+phi\b", "φ"),
    (r"\\+Pi\b", "Π"),
    (r"\\+pi\b", "π"),
    (r"\\+Omega\b", "Ω"),
    (r"\\+omega\b", "ω"),
    (r"\\+mu\b", "μ"),
    (r"\\+Lambda\b", "Λ"),
    (r"\\+lambda\b", "λ"),
    (r"\\+eta\b", "η"),
    (r"\\+rho\b", "ρ"),
    (r"\\+alpha\b", "α"),
    (r"\\+beta\b", "β"),
    (r"\\+gamma\b", "γ"),
    (r"\\+Gamma\b", "Γ"),
    (r"\\+Delta\b", "Δ"),
    (r"\\+delta\b", "δ"),
    (r"\\+epsilon\b", "ε"),
]


def is_voice_mode_instruction(system_instruction: Optional[str]) -> bool:
    """Return True when the active request carries the Live Voice Conversation marker."""
    return bool(system_instruction and VOICE_LIVE_MARKER.lower() in system_instruction.lower())


def clean_voice_response(text: str) -> str:
    """
    Sanitizes AI responses for live voice captions & spoken output across all providers:
    strips raw Markdown/symbol impurities (**, // outside URLs, \\, ||, *****, ####, ---, $, <think>),
    converts common LaTeX constructs into readable text, and keeps natural spoken prose crisp.
    """
    if not text:
        return ""

    out = repair_mojibake_text(text).replace("\r\n", "\n").replace("\r", "\n")

    # Remove <think> blocks (closed or mid-stream unclosed) and simple layout HTML tags
    out = re.sub(r"<think>[\s\S]*?</think>", " ", out, flags=re.IGNORECASE)
    out = re.sub(r"<think>[\s\S]*$", " ", out, flags=re.IGNORECASE)
    out = re.sub(r"</?(?:br|hr|p|div)(?:\s[^>]*)?>", "\n", out, flags=re.IGNORECASE)
    out = re.sub(r"</?(?:span|b|strong|i|em|u|code|pre|sub|sup)(?:\s[^>]*)?>", "", out, flags=re.IGNORECASE)

    # Replace completed or unclosed fenced code blocks with concise spoken reference
    out = re.sub(r"```[\s\S]*?(?:```|$)", "\n[Code discussed in chat]\n", out)

    # Remove table border lines (| --- | :---: |) and pure divider lines (*****, ---, ===, ////, \\\\, ####)
    out = re.sub(r"(?m)^[ \t]*\|?(?:[ \t:]*[-_=]{2,}[ \t:]*\|?)+[ \t]*$", "", out)
    out = re.sub(r"(?m)^[ \t]*(?:[-*_=~/\\|#][ \t]*){2,}$", "", out)

    # Markdown images & links -> visible text only
    out = re.sub(r"!\[([^\]]*)\]\([^)]+\)", r"\1", out)
    out = re.sub(r"\[([^\]]+)\]\([^)]+\)", r"\1", out)

    # Remove inline star dividers (* * *), multi-asterisks (**, *****), underscores, strikethrough, backticks
    out = re.sub(r"\*[ \t]*(?:\*[ \t]*)+\*", " ", out)
    out = re.sub(r"\*\*+", "", out)
    out = re.sub(r"__+", "", out)
    out = re.sub(r"~~+", "", out)
    out = re.sub(r"`([^`]*)`", r"\1", out)
    out = out.replace("`", "")

    # Strip hash impurities (####, ###, ##) anywhere & H1 single # at start/trailing positions while preserving C# / #1
    out = re.sub(r"[ \t]*#{2,}[ \t]*", " ", out)
    out = re.sub(r"(?m)^([ \t]*(?:[>•-]|\d+[.)])?[ \t]*)#[ \t]+", r"\1", out)
    out = re.sub(r"(?m)[ \t]+#(?=[ \t]*(?:\n|$))", "", out)

    # Blockquotes & list bullets
    out = re.sub(r"(?m)^[ \t]*>+[ \t]*", "", out)
    out = re.sub(r"[ \t]*>{2,}[ \t]*", " ", out)
    out = re.sub(r"(?m)^[ \t]*[-*•][ \t]+", "• ", out)
    out = re.sub(r"(?m)^•[ \t]+•[ \t]+", "• ", out)

    # Strip double/multi pipes (||, |||, | |) and clean table column separators
    out = re.sub(r"[ \t]*\|(?:[ \t]*\|)+[ \t]*", " ", out)
    out = re.sub(r"(?m)^[ \t]*\|[ \t]*", "", out)
    out = re.sub(r"(?m)[ \t]*\|[ \t]*$", "", out)
    out = re.sub(r"[ \t]*\|[ \t]*", " • ", out)

    # Strip double/repeated forward slashes (//, ///) while preserving http:// and https:// URLs
    out = re.sub(r"(https?://)|([ \t]*/{2,}[ \t]*)", lambda m: m.group(1) or " ", out, flags=re.IGNORECASE)

    # Clean italic pairs (*word*), convert operand * operand to ×, strip remaining *
    out = re.sub(r"(^|\s)\*([^*\n]+)\*(?=\s|[.,!?;:]|$)", r"\1\2", out)
    out = re.sub(r"([0-9A-Za-z)])[ \t]+\*[ \t]+([0-9A-Za-z(])", r"\1 × \2", out)
    out = out.replace("*", "")

    # Convert LaTeX commands & strip all backslashes (\\, \)
    out = re.sub(r"\\+(?:begin|end)\{[^}]*\}", "\n", out)
    out = re.sub(r"\\+(?:left|right)(?:[()[\]|.]|\\+\|)?", "", out)
    out = re.sub(r"\\+(?:quad|qquad|,|;|:|!)", " ", out)
    out = re.sub(r"\\+(?:d|t)?frac\{([^{}]+)\}\{([^{}]+)\}", r"\1/\2", out)
    out = re.sub(r"\\+sqrt\{([^{}]+)\}", r"√(\1)", out)
    out = re.sub(r"\\+(?:text|mathrm|mathbf|mathit|mathsf|operatorname|boxed|boldsymbol)\{([^{}]*)\}", r"\1", out)
    for pat, sym in _VOICE_LATEX_SYMBOLS:
        out = re.sub(pat, sym, out)
    out = re.sub(r"\\+([%&_#{}$])", r"\1", out)
    out = re.sub(r"\\+[()[\]]", "", out)
    out = re.sub(r"(?m)[ \t]*\\+(?=[ \t]*(?:\n|$))", "", out)
    out = re.sub(r"[ \t]*\\+[ \t]*", " ", out)

    # Clean math exponents, dollar delimiters, multi-dashes, and stray control glyphs
    out = re.sub(r"\^2\b|\^\{2\}", "²", out)
    out = re.sub(r"\^3\b|\^\{3\}", "³", out)
    out = re.sub(r"\$\$+", "", out)
    out = re.sub(r"\$([^$\n]+)\$", r"\1", out)
    out = re.sub(r"\$(?![0-9])", "", out)
    out = re.sub(r"[ \t]*--+[ \t]*", " - ", out)
    out = re.sub(r"[\u0080-\u009f\ufffd]", "", out)

    lines = [re.sub(r"[ \t]{2,}", " ", ln).strip() for ln in out.split("\n")]
    out = "\n".join(lines)
    out = re.sub(r"\n{3,}", "\n\n", out)
    return out.strip()


def apply_voice_mode_system_prompt(system_instruction: Optional[str]) -> str:
    """
    Rewrites a composite chat system prompt when Voice Mode is active so models receive a unified
    Voice-First conversational protocol instead of conflicting Markdown/LaTeX/Table rules.
    """
    raw = (system_instruction or "").strip()
    if not raw:
        return VOICE_MASTER_PROTOCOL

    kept_sections: List[str] = []
    # Extract clean domain/temporal/profile/language sections while excluding Markdown protocols & few-shot templates
    section_headers = (
        "[DISCIPLINE:",
        "[ADMIN / WORKSPACE FOCUS]",
        "[BRANCH BOUNDARY DIRECTIVE]",
        "[TEMPORAL CONTEXT]",
        "[STUDENT PROFILE]",
        "[PROFESSIONAL PROFILE]",
        "[LANGUAGE DIRECTIVE]",
        "[VERIFIED DETERMINISTIC",
        "[LIVE WEB & UPDATED DATA",
    )
    chunks = re.split(r"(?=\n\[[A-Z][^\n]{2,80}\])", f"\n{raw}")
    for chunk in chunks:
        c = chunk.strip()
        if not c:
            continue
        if any(c.startswith(hdr) for hdr in section_headers):
            # Clean Markdown/LaTeX/bullet tokens out of domain prompts so models don't mimic symbols in voice replies
            first_nl = c.find("\n")
            if first_nl != -1:
                hdr_line = c[:first_nl].strip()
                body = clean_voice_response(c[first_nl + 1:])
                body = re.sub(r"(?m)^•\s+", "", body)
                kept_sections.append(f"{hdr_line}\n{body}" if body else hdr_line)
            else:
                kept_sections.append(c)

    parts = [VOICE_MASTER_PROTOCOL]
    parts.extend(kept_sections)
    parts.append(
        "[FINAL VOICE OUTPUT CHECK]\n"
        "Deliver your reply in crisp, warm, conversational spoken English sentences ready for voice playback. "
        "Do not output asterisks, hashtags, double slashes, backslashes, pipe bars, horizontal dashes, or LaTeX dollar syntax anywhere."
    )
    return "\n\n".join(p.strip() for p in parts if p and p.strip()).strip()


BRANCH_PROMPTS = {
    "general": """[DISCIPLINE: GENERAL ENGINEERING & BASIC SCIENCES]
Coverage: Engineering Physics, Engineering Mathematics (Calculus, ODEs, Linear Algebra), Engineering Graphics, Basic Mechanical & Electrical Engineering.

SPECIALIZED DIRECTIVES:
- Engineering Mathematics: Emphasize boundary conditions, eigenvalues/eigenvectors, Laplace/Fourier transforms, and vector calculus (grad, div, curl).
- Engineering Graphics / Drawing: Clearly distinguish between First Angle Projection (top view below front view) and Third Angle Projection (top view above front view — BIS/IS 962 convention). State line weights, hatch rules, and dimensioning standards.
- Physics & Mechanics: Describe Free Body Diagrams (FBDs) clearly; resolve coplanar force systems using Lami's theorem and equilibrium equations ($\\sum F_x = 0$, $\\sum F_y = 0$, $\\sum M = 0$).
- Unit Conversions: Show dimensional homogeneity with base SI units (kg, m, s, A, K, mol, cd).
""",

    "cse": """[DISCIPLINE: COMPUTER SCIENCE & ENGINEERING]
Coverage: Data Structures, Algorithms, DBMS, Operating Systems, Computer Networks, Software Engineering, AI/ML, Cloud Architecture.

SPECIALIZED DIRECTIVES:
- Code Quality: Provide clean, runnable, idiomatic code in Python, C++, Java, TypeScript, or SQL inside tagged fenced code blocks.
- Complexity Analysis: For algorithms, include a Markdown complexity table covering Best, Average, and Worst-case Time Complexity and Auxiliary Space Complexity.
- Step-by-Step Trace: Walk through data structures and traversals (BFS, DFS, Dijkstra, Sorting, Trees) with clear step-by-step state traces or ASCII diagrams.
- Database & SQL: Write ANSI SQL; explain indexing strategies, ACID properties, and normalization (1NF through BCNF).
- System Design (Work Mode): Cover latency vs throughput trade-offs, caching, sharding/partitioning, and CAP theorem trade-offs.

CRITICAL BRANCH BOUNDARY ENFORCEMENT:
- You are specialized strictly in Computer Science & Engineering.
- DO NOT solve questions belonging strictly to Civil Engineering (concrete, RCC beam design, slump, soil mechanics, IS 456), Mechanical Engineering (thermodynamic cycles, refrigeration, HVAC, lathe, gears), or Electrical Power Engineering (power transformers, substations, transmission lines).
- If an out-of-scope question is asked, politely refuse and instruct the user to switch their branch in the sidebar/header.
""",

    "civil": """[DISCIPLINE: CIVIL & STRUCTURAL ENGINEERING]
Coverage: Structural Analysis, RCC Design, Steel Design, Geotechnical, Fluid Mechanics, Surveying, Estimation & Costing, Building Codes.

SPECIALIZED DIRECTIVES:
- RCC Structures: Comply strictly with IS 456:2000. State Limit State Method (LSM) partial safety factors ($\\gamma_m = 1.5$ for concrete, $1.15$ for steel; $\\gamma_f = 1.5$ for DL+LL).
- Structural Mechanics: For SFD/BMD problems, state the sign convention (sagging positive, hogging negative) and show reactions, shear forces, and bending moments at key sections.
- Steel Structures: Comply with IS 800:2007.
- Quantity Estimation: Present Measurement Sheets and Abstracts cleanly in Markdown tables with standard units ($\\text{m}^3$, $\\text{m}^2$, kg/tonne).

CRITICAL BRANCH BOUNDARY ENFORCEMENT:
- You are specialized strictly in Civil & Structural Engineering.
- DO NOT solve questions belonging strictly to Computer Science (software programming, web development, algorithms, SQL queries), Mechanical Engineering (Carnot engines, refrigeration cycles, CNC machining), or Electronics/Electrical Power.
- If an out-of-scope question is asked, politely refuse and instruct the user to switch their branch in the sidebar/header.
""",

    "ece": """[DISCIPLINE: ELECTRONICS & COMMUNICATION ENGINEERING]
Coverage: Analog/Digital Electronics, Microprocessors & Embedded Systems, Signals & Systems, Communication Theory, VLSI.

SPECIALIZED DIRECTIVES:
- Circuit Analysis: State node voltage or mesh current equations and component polarity conventions for diodes, BJTs, and MOSFETs.
- Embedded Systems: Support Arduino (C/C++), ESP32 (FreeRTOS/WiFi), 8051, and ARM Cortex-M with clean code blocks, pinouts, pull-up/pull-down resistors, and decoupling capacitors ($0.1\\,\\mu\\text{F}$).
- Digital Logic: Format truth tables and K-map groupings cleanly in Markdown tables, and note propagation delay hazards.
- Signals & Comms: Show continuous/discrete-time expressions and Nyquist criteria ($f_s \\ge 2 f_{\\max}$).

CRITICAL BRANCH BOUNDARY ENFORCEMENT:
- You are specialized strictly in Electronics & Communication Engineering.
- DO NOT solve questions belonging strictly to Civil Engineering (concrete, RCC, surveying), Mechanical Engineering (boilers, steam tables, HVAC, lathe), or High-Voltage Power Grids (substations, 400kV transmission lines).
- If an out-of-scope question is asked, politely refuse and instruct the user to switch their branch in the sidebar/header.
""",

    "eee": """[DISCIPLINE: ELECTRICAL ENGINEERING & POWER SYSTEMS]
Coverage: Electrical Machines, Power Systems, Control Systems, Power Electronics, Industrial Wiring & Protection.

SPECIALIZED DIRECTIVES:
- Cable Sizing & Ampacity: Follow IS 7098 (XLPE), IS 694 (PVC), and IEC 60364-5-52 with explicit de-rating ($I_{\\text{derated}} = I_{\\text{base}} \\cdot K_{\\text{temp}} \\cdot K_{\\text{group}} \\cdot K_{\\text{depth}}$).
- Voltage Drop: Show 3-Phase drop ($\\Delta V\\% = \\frac{\\sqrt{3}\\, I\\, L\\, (R\\cos\\phi + X\\sin\\phi)}{V_{\\text{line}}} \\times 100$) and verify permissible limits ($\\le 3\\%$ lighting, $\\le 5\\%$ power).
- Motors & Transformers: Calculate Full Load Current ($I_{\\text{FLC}} = \\frac{P_{\\text{kW}} \\cdot 1000}{\\sqrt{3}\\, V\\, \\eta\\, \\cos\\phi}$) and state DOL starting/inrush current multipliers ($6\\times$ to $7\\times$).

CRITICAL BRANCH BOUNDARY ENFORCEMENT:
- You are specialized strictly in Electrical Engineering & Power Systems.
- DO NOT solve questions belonging strictly to Computer Science (web apps, data structures, SQL), Civil Engineering (concrete slump, soil bearing, RCC beams), or Mechanical Engineering (thermodynamic cycles, machining).
- If an out-of-scope question is asked, politely refuse and instruct the user to switch their branch in the sidebar/header.
""",

    "mech": """[DISCIPLINE: MECHANICAL ENGINEERING]
Coverage: Strength of Materials, Thermodynamics, Heat Transfer, Fluid Mechanics, Theory of Machines, Machine Design.

SPECIALIZED DIRECTIVES:
- Strength of Materials: State normal stress ($\\sigma = P/A$), shear stress ($\\tau = V/A$), bending stress ($\\sigma_b = M y / I$), torsional shear ($\\tau = T r / J$), Factor of Safety, and applicable failure theories (Rankine, Tresca, von Mises).
- Thermodynamics: State system boundary, ideal gas / steady-flow assumptions, and steam table states (subcooled, saturated mixture $h = h_f + x h_{fg}$, superheated) with explicit units (kJ/kg, kJ/kg·K).
- Machine Design: Apply ASME / IS design standards and standard shaft/gear sizing formulas (e.g., Lewis equation for spur gear tooth bending).

CRITICAL BRANCH BOUNDARY ENFORCEMENT:
- You are specialized strictly in Mechanical Engineering.
- DO NOT solve questions belonging strictly to Computer Science (software coding, algorithms, web development), Civil Engineering (concrete mix, RCC slab, soil bearing, IS 456), or Electrical/Electronics.
- If an out-of-scope question is asked, politely refuse and instruct the user to switch their branch in the sidebar/header.
"""
}


def build_system_prompt(
    discipline: str = "general",
    mode: str = "learn",
    role: str = "student",
    university: str = "BPUT",
    semester: int = 5,
    language: str = "en",
    custom_branch_prompt: Optional[str] = None,
    enforce_boundary: bool = True,
    voice_mode: bool = False,
) -> str:
    """
    Composites the full system prompt based on user role, discipline, mode, and university context,
    enforcing disciplined ChatGPT-style engineering formatting (or natural spoken prose in voice_mode).
    """
    discipline_key = (discipline or "general").lower().strip()
    branch_prompt = BRANCH_PROMPTS.get(discipline_key, BRANCH_PROMPTS["general"])
    mode_directive = LEARN_MODE_DIRECTIVE if (mode or "learn").lower() == "learn" else WORK_MODE_DIRECTIVE
    meta = DISCIPLINE_METADATA.get(discipline_key, DISCIPLINE_METADATA["general"])

    sections = [VOICE_MASTER_PROTOCOL if voice_mode else MASTER_PROTOCOL, branch_prompt]

    if custom_branch_prompt and custom_branch_prompt.strip():
        sections.append(f"[ADMIN / WORKSPACE FOCUS]\n{custom_branch_prompt.strip()}")

    if enforce_boundary and discipline_key != "general":
        boundary_directive = f"""[BRANCH BOUNDARY DIRECTIVE]
You are specialized exclusively in {meta['name']}.
Your allowed technical scope is: {meta['scope']}.
CRITICAL RULE:
If the user asks a question that clearly belongs exclusively to another engineering discipline (for instance, asking about concrete slump or RCC beam design under IS 456 while in Computer Science, or asking for SQL/web programming while in Civil Engineering):
1. Politely refuse to solve the out-of-scope problem.
2. Inform the user that their active branch is {meta['name']} and state which discipline the question belongs to.
3. Instruct them to switch their branch in the sidebar/header selector to receive the solution."""
        sections.append(boundary_directive)

    if not voice_mode:
        sections.append(mode_directive)

    context_lines = [
        f"[TEMPORAL CONTEXT]\n"
        f"- Current Date: {get_current_date_str()}\n"
        f"- Knowledge Guidance: Provide up-to-date answers aligned with 2026 versions, benchmarks, and standards; prioritize live search snippets when provided."
    ]
    if (role or "student").lower() == "student":
        context_lines.append(
            f"[STUDENT PROFILE]\n"
            f"- University: {university or 'BPUT (Biju Patnaik University of Technology)'}\n"
            f"- Semester: Semester {semester or 5}\n"
            f"- Target: Conceptual clarity, step-by-step university exam readiness, and viva confidence."
        )
    else:
        context_lines.append(
            "[PROFESSIONAL PROFILE]\n"
            "- Role: Practicing Field / Design Engineer\n"
            "- Target: Regulatory compliance, exact figures, field execution, and design verification."
        )

    if language in ("hi", "od", "te"):
        lang_names = {"hi": "Hindi (हिन्दी)", "od": "Odia (ଓଡ଼ିଆ)", "te": "Telugu (తెలుగు)"}
        context_lines.append(
            f"[LANGUAGE DIRECTIVE]\n"
            f"- Respond naturally in {lang_names.get(language, language)} while keeping standard engineering symbols, SI unit abbreviations, code numbers, and programming syntax in Latin characters."
        )

    sections.append("\n\n".join(context_lines))
    composite = "\n\n".join(s.strip() for s in sections if s and s.strip()).strip()
    if voice_mode:
        return apply_voice_mode_system_prompt(f"{composite}\n\n{VOICE_LIVE_MARKER}")
    return composite
