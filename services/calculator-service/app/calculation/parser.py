"""Parser of the calculation code: the small JavaScript subset the calculators are written in.

The code is NEVER run as Python or JavaScript: it becomes a tree of nodes, `interpreter` walks it.
Everything outside the subset is refused here with a message in Ukrainian and a line number.
Node types have the ESTree names, like in admin-v2 (src/lib/calculation/interpreter.ts).
"""
import re
from typing import Any, NoReturn, Optional

from app.calculation.values import CalcError, number_text


class Node:
    """`line` and `column` of the start; the other fields depend on `type`"""

    def __init__(self, type: str, at: "Token", end: int, **fields: Any):
        self.type = type
        self.start = at.start
        self.end = end
        self.line = at.line
        self.column = at.column
        self.__dict__.update(fields)


class Token:
    __slots__ = ("kind", "value", "start", "end", "line", "column", "newline", "pair")

    def __init__(self, kind: str, value: Any, start: int, end: int, line: int, column: int, newline: bool):
        #: num, str, template, name, word (a reserved word), op, end
        self.kind = kind
        self.value = value
        self.start = start
        self.end = end
        self.line = line
        self.column = column
        #: there is a line break before the token
        self.newline = newline
        #: index of the closing bracket
        self.pair: Optional[int] = None


WORDS = frozenset(
    "break case catch class const continue debugger default delete do else export extends false finally for function if import in instanceof "
    "let new null return super switch this throw true try typeof var void while with".split()
)
#: words after which `/` starts a regular expression, not a division
_VALUE_WORDS = frozenset(["this", "true", "false", "null", "super"])

_OPS = sorted(
    "{ } ( ) [ ] ; , : ? . ... ?. => = == === != !== < > <= >= + - * / % ** ++ -- ! ~ & | ^ && || ?? << >> >>> "
    "+= -= *= /= %= **= &= |= ^= <<= >>= >>>= &&= ||= ??=".split(),
    key=len,
    reverse=True,
)
_OP = re.compile("|".join(re.escape(x) for x in _OPS))
_SPACE = re.compile(r"(?:[\s\ufeff]|//[^\n\r\u2028\u2029]*|/\*.*?\*/)+", re.S)
_NAME = re.compile(r"[\w$]+")
_NUMBER = re.compile(r"0[xX][0-9a-fA-F_]+|0[oO][0-7_]+|0[bB][01_]+|(?:\d[\d_]*(?:\.[\d_]*)?|\.\d[\d_]*)(?:[eE][+-]?\d[\d_]*)?", re.A)
_LINE_BREAK = re.compile(r"\r\n|[\n\r\u2028\u2029]")
_ESCAPES = {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f", "v": "\v", "0": "\0"}

_BINARY = {
    "??": 1, "||": 1, "&&": 2, "|": 3, "^": 4, "&": 5, "==": 6, "!=": 6, "===": 6, "!==": 6, "<": 7, ">": 7, "<=": 7, ">=": 7,
    "in": 7, "instanceof": 7, "<<": 8, ">>": 8, ">>>": 8, "+": 9, "-": 9, "*": 10, "/": 10, "%": 10, "**": 11,
}  # fmt: skip
_LOGICAL = frozenset(["??", "||", "&&"])
_ALLOWED_BINARY = frozenset(["+", "-", "*", "/", "%", "**", "<", ">", "<=", ">=", "===", "!==", "==", "!="])
_ASSIGN = frozenset("= += -= *= /= %= **= &= |= ^= <<= >>= >>>= &&= ||= ??=".split())
_ALLOWED_ASSIGN = frozenset("= += -= *= /= %=".split())

_NO_ASYNC = "async і await заборонено"
_NO_PATTERN = "Деструктуризацію заборонено"
_NO_SPREAD = "Оператор … заборонено"
_NO_METHODS = "Методи, get і set в обʼєктах заборонено"
_NO_VAR = "var заборонено — використовуйте let або const"
_NO_STATEMENT = {
    "while": "Цикл while заборонено — використовуйте for",
    "do": "Цикл do…while заборонено — використовуйте for",
    "class": "Класи заборонено",
    "try": "try і catch заборонено",
    "throw": "throw заборонено",
    "switch": "switch заборонено — використовуйте if / else",
    "break": "break заборонено",
    "continue": "continue заборонено",
    "with": "with заборонено",
    "debugger": "debugger заборонено",
    "var": _NO_VAR,
}
_NO_EXPRESSION = {"class": "Класи заборонено", "new": "Оператор new заборонено", "this": "this заборонено"}


def refuse(at: Any, message: str) -> NoReturn:
    raise CalcError(message, at.line, at.column)


def syntax(at: Any, message: str = "неочікуваний символ") -> NoReturn:
    refuse(at, f"Синтаксична помилка: {message}")


class _Lexer:
    def __init__(self, src: str):
        self.src = src
        self.pos = 0
        self.line = 1
        self.line_start = 0

    def token(self, kind: str, value: Any, start: int, newline: bool = False) -> Token:
        return Token(kind, value, start, self.pos, self.line, start - self.line_start, newline)

    def lines(self, start: int, end: int) -> bool:
        """counts the line breaks of a passed piece"""
        found = False
        for m in _LINE_BREAK.finditer(self.src, start, end):
            found = True
            self.line += 1
            self.line_start = m.end()
        return found

    def read(self, in_template: bool = False) -> list[Token]:
        """tokens up to the end of the code, or to the `}` that closes `${`"""
        src = self.src
        out: list[Token] = []
        stack: list[int] = []
        while True:
            newline = False
            m = _SPACE.match(src, self.pos)
            if m:
                newline = self.lines(self.pos, m.end())
                self.pos = m.end()
            start = self.pos
            if start >= len(src):
                if in_template:
                    syntax(self.token("end", "", start), "незакритий шаблон")
                out.append(self.token("end", "", start, newline))
                return out
            c = src[start]
            if in_template and c == "}" and not stack:
                out.append(self.token("end", "", start, newline))
                return out
            at = self.token("", None, start, newline)
            if c in "\"'":
                at.value = self.string(at, c)
                at.kind = "str"
            elif c == "`":
                at.value = self.template(at)
                at.kind = "template"
            elif c.isdigit() or (c == "." and src[start + 1 : start + 2].isdigit()):
                at.value = self.number(at)
                at.kind = "num"
            elif c == "$" or c == "_" or c.isalpha():
                self.pos = _NAME.match(src, start).end()  # type: ignore[union-attr]
                at.value = src[start : self.pos]
                at.kind = "word" if at.value in WORDS else "name"
            else:
                m = _OP.match(src, start)
                if not m:
                    syntax(at, f"неочікуваний символ '{c}'")
                op = m.group()
                if src.startswith("/*", start):
                    syntax(at, "незакритий коментар")
                if op == "?." and src[start + 2 : start + 3].isdigit():
                    op = "?"
                if op in ("/", "/=") and not (out and _ends_value(out[-1])):
                    refuse(at, "Регулярні вирази заборонено")
                self.pos = start + len(op)
                at.kind = "op"
                at.value = op
                if op in ("(", "[", "{"):
                    stack.append(len(out))
                elif op in (")", "]", "}") and stack:
                    out[stack.pop()].pair = len(out)
            at.end = self.pos
            out.append(at)

    def number(self, at: Token) -> float:
        m = _NUMBER.match(self.src, at.start)
        text = m.group() if m else ""
        self.pos = at.start + len(text)
        after = self.src[self.pos : self.pos + 1]
        if after == "n":
            refuse(at, "BigInt заборонено")
        digits = text.replace("_", "")
        if not m or after.isalnum() or after in ("_", "$") or "__" in text or text.endswith("_"):
            syntax(at, "неправильне число")
        if digits[:2].lower() in ("0x", "0o", "0b"):
            return float(int(digits, 0))
        if len(digits) > 1 and digits[0] == "0" and digits[1].isdigit():
            syntax(at, "число починається з нуля")
        return float(digits)

    def escape(self, at: Token) -> str:
        """after a backslash"""
        src = self.src
        c = src[self.pos : self.pos + 1]
        self.pos += 1
        if c in ("x", "u"):
            m = re.compile(r"[0-9a-fA-F]{2}" if c == "x" else r"[0-9a-fA-F]{4}|\{[0-9a-fA-F]{1,6}\}").match(src, self.pos)
            code = int(m.group().strip("{}"), 16) if m else 0x110000
            if code > 0x10FFFF:
                syntax(at, "неправильний код символу")
            self.pos = m.end()  # type: ignore[union-attr]
            return chr(code)
        if c in "\n\r\u2028\u2029":
            if c == "\r" and src[self.pos : self.pos + 1] == "\n":
                self.pos += 1
            self.lines(self.pos - 1, self.pos)
            return ""
        return _ESCAPES.get(c, c)

    def string(self, at: Token, quote: str) -> str:
        self.pos += 1
        out: list[str] = []
        while True:
            c = self.src[self.pos : self.pos + 1]
            if not c or c in "\n\r":
                syntax(at, "незакритий рядок")
            self.pos += 1
            if c == quote:
                return "".join(out)
            out.append(self.escape(at) if c == "\\" else c)

    def template(self, at: Token) -> tuple[list[str], list[list[Token]]]:
        self.pos += 1
        texts: list[str] = []
        parts: list[list[Token]] = []
        out: list[str] = []
        while True:
            c = self.src[self.pos : self.pos + 1]
            if not c:
                syntax(at, "незакритий шаблон")
            self.pos += 1
            if c == "`":
                texts.append("".join(out))
                return texts, parts
            if c == "$" and self.src[self.pos : self.pos + 1] == "{":
                self.pos += 1
                texts.append("".join(out))
                out = []
                parts.append(self.read(in_template=True))
                self.pos += 1
            elif c == "\\":
                out.append(self.escape(at))
            else:
                if c == "\n":
                    self.lines(self.pos - 1, self.pos)
                out.append(c)


def _ends_value(t: Token) -> bool:
    return t.kind in ("num", "str", "template", "name") or (t.kind == "word" and t.value in _VALUE_WORDS) or (t.kind == "op" and t.value in (")", "]", "}", "++", "--"))


class _Parser:
    def __init__(self, tokens: list[Token], scopes: list[dict[str, str]], functions: int = 0):
        self.tokens = tokens
        self.i = 0
        self.tok = tokens[0]
        #: names declared in every open block: a name cannot be declared twice in one of them
        self.scopes = scopes
        self.functions = functions
        self.no_in = False

    # ---- tokens

    def next(self) -> Token:
        t = self.tok
        if t.kind != "end":
            self.i += 1
            self.tok = self.tokens[self.i]
        return t

    def ahead(self, k: int = 1) -> Token:
        return self.tokens[min(self.i + k, len(self.tokens) - 1)]

    def at(self, value: str) -> bool:
        return self.tok.value == value and self.tok.kind in ("op", "word")

    def eat(self, value: str) -> bool:
        if self.at(value):
            self.next()
            return True
        return False

    def expect(self, value: str) -> Token:
        if not self.at(value):
            syntax(self.tok)
        return self.next()

    @property
    def last_end(self) -> int:
        return self.tokens[self.i - 1].end

    def semicolon(self) -> None:
        if not (self.eat(";") or self.at("}") or self.tok.kind == "end" or self.tok.newline):
            syntax(self.tok)

    # ---- names

    def declare(self, id: Node, kind: str) -> None:
        scope = self.scopes[-1]
        was = scope.get(id.name)
        if was == "let" or (was and kind == "let"):
            syntax(id, f"імʼя «{id.name}» вже оголошено")
        scope[id.name] = kind

    def binding(self, kind: str) -> Node:
        t = self.tok
        if t.kind == "op" and t.value in ("{", "["):
            refuse(t, _NO_PATTERN)
        if t.kind == "op" and t.value == "...":
            refuse(t, _NO_SPREAD)
        id = self.identifier()
        self.declare(id, kind)
        return id

    def identifier(self) -> Node:
        t = self.tok
        if t.kind == "word":
            syntax(t, f"слово «{t.value}» зарезервоване")
        if t.kind != "name":
            syntax(t)
        self.next()
        return Node("Identifier", t, t.end, name=t.value)

    # ---- statements

    def program(self) -> Node:
        at = self.tok
        body = []
        while self.tok.kind != "end":
            body.append(self.statement())
        return Node("Program", at, self.tok.end, body=body)

    def block(self) -> list[Node]:
        self.expect("{")
        body = []
        while not self.at("}"):
            if self.tok.kind == "end":
                syntax(self.tok)
            body.append(self.statement())
        self.next()
        return body

    def inner(self) -> Node:
        """the body of if, else and for"""
        if self.tok.kind == "word" and self.tok.value in ("let", "const"):
            syntax(self.tok)
        self.scopes.append({})
        node = self.statement()
        self.scopes.pop()
        return node

    def statement(self) -> Node:
        t = self.tok
        if t.kind == "op":
            if t.value == ";":
                self.next()
                return Node("EmptyStatement", t, t.end)
            if t.value == "{":
                self.scopes.append({})
                body = self.block()
                self.scopes.pop()
                return Node("BlockStatement", t, self.last_end, body=body)
        elif t.kind == "word":
            w = t.value
            if w in _NO_STATEMENT:
                refuse(t, _NO_STATEMENT[w])
            if w in ("let", "const"):
                node = self.variables()
                self.semicolon()
                return node
            if w == "function":
                return self.function(declaration=True)
            if w == "return":
                if not self.functions:
                    syntax(t, "return поза функцією")
                self.next()
                bare = self.at(";") or self.at("}") or self.tok.kind == "end" or self.tok.newline
                argument = None if bare else self.expression()
                self.semicolon()
                return Node("ReturnStatement", t, self.last_end, argument=argument)
            if w == "if":
                self.next()
                self.expect("(")
                test = self.expression()
                self.expect(")")
                consequent = self.inner()
                alternate = self.inner() if self.eat("else") else None
                return Node("IfStatement", t, self.last_end, test=test, consequent=consequent, alternate=alternate)
            if w == "for":
                return self.loop()
            if w in ("import", "export"):
                syntax(t, f"неочікуване слово «{w}»")
        elif t.kind == "name":
            if t.value == "async" and self.ahead().value == "function" and not self.ahead().newline:
                refuse(t, _NO_ASYNC)
            if self.ahead().kind == "op" and self.ahead().value == ":":
                refuse(t, "Мітки заборонено")
        expression = self.expression()
        self.semicolon()
        return Node("ExpressionStatement", t, self.last_end, expression=expression)

    def variables(self, in_for: bool = False) -> Node:
        at = self.next()
        declarations = []
        while True:
            id = self.binding("let")
            init = self.assignment() if self.eat("=") else None
            if init is None and at.value == "const" and not (in_for and (self.tok.value in ("of", "in"))):
                syntax(self.tok, "константі бракує значення")
            declarations.append(Node("VariableDeclarator", at, self.last_end, id=id, init=init))
            if not self.eat(","):
                return Node("VariableDeclaration", at, self.last_end, kind=at.value, declarations=declarations)

    def loop(self) -> Node:
        at = self.next()
        if self.tok.value == "await":
            refuse(at, _NO_ASYNC)
        self.expect("(")
        self.scopes.append({})
        init: Optional[Node] = None
        self.no_in = True
        if self.at("var"):
            refuse(self.tok, _NO_VAR)
        if self.at("let") or self.at("const"):
            init = self.variables(in_for=True)
        elif not self.at(";"):
            init = self.expression()
        self.no_in = False
        if init and self.at("in"):
            refuse(at, "Цикл for…in заборонено — використовуйте for…of")
        if init and self.tok.kind == "name" and self.tok.value == "of":
            if init.type == "VariableDeclaration" and (len(init.declarations) > 1 or init.declarations[0].init):
                syntax(self.tok)
            self.target(init)
            self.next()
            right = self.assignment()
            self.expect(")")
            node = Node("ForOfStatement", at, 0, init=init, right=right, body=self.inner())
        else:
            self.expect(";")
            test = None if self.at(";") else self.expression()
            self.expect(";")
            update = None if self.at(")") else self.expression()
            self.expect(")")
            node = Node("ForStatement", at, 0, init=init, test=test, update=update, body=self.inner())
        self.scopes.pop()
        node.end = self.last_end
        return node

    # ---- functions

    def function(self, declaration: bool = False) -> Node:
        at = self.expect("function")
        if self.at("*"):
            refuse(at, "Генератори заборонено")
        id = None
        if declaration:
            id = self.identifier()
            self.declare(id, "function")
        elif self.tok.kind == "name":
            id = self.identifier()
        self.expect("(")
        params, body = self.signature(arrow=False)
        return Node("FunctionDeclaration" if declaration else "FunctionExpression", at, self.last_end, id=id, params=params, body=body)

    def signature(self, arrow: bool) -> tuple[list[Node], Node]:
        """parameters up to `)` and the body"""
        self.scopes.append({})
        params = []
        while not self.at(")"):
            params.append(self.binding("param"))
            if self.at("="):
                refuse(self.tok, "Значення параметрів за замовчуванням заборонено")
            if not self.eat(","):
                break
        self.expect(")")
        if arrow:
            self.expect("=>")
        return params, self.body(arrow)

    def body(self, arrow: bool) -> Node:
        t = self.tok
        if arrow and not self.at("{"):
            node = self.assignment()
        else:
            outer, self.no_in = self.no_in, False
            self.functions += 1
            body = self.block()
            self.functions -= 1
            self.no_in = outer
            node = Node("BlockStatement", t, self.last_end, body=body)
        self.scopes.pop()
        return node

    # ---- expressions

    def expression(self) -> Node:
        node = self.assignment()
        if self.at(","):
            refuse(node, "Оператор «кома» заборонено")
        return node

    def target(self, node: Node) -> None:
        if node.type in ("ObjectExpression", "ArrayExpression"):
            refuse(node, _NO_PATTERN)
        if node.type not in ("Identifier", "MemberExpression", "VariableDeclaration"):
            syntax(node, "присвоєння не змінній")

    def assignment(self) -> Node:
        t = self.tok
        if t.kind == "name":
            after = self.ahead()
            if t.value in ("async", "await") and not after.newline and (after.kind == "name" or after.value in ("function", "(")):
                refuse(t, _NO_ASYNC)
            if after.value == "=>" and after.kind == "op" and not after.newline:
                self.scopes.append({})
                params = [self.binding("param")]
                self.next()
                return self.done("ArrowFunctionExpression", t, id=None, params=params, body=self.body(arrow=True))
        elif t.kind == "op" and t.value == "(" and t.pair is not None:
            after = self.tokens[t.pair + 1]
            if after.value == "=>" and after.kind == "op" and not after.newline:
                self.next()
                params, body = self.signature(arrow=True)
                return Node("ArrowFunctionExpression", t, self.last_end, id=None, params=params, body=body)
        left = self.binary(0)
        if self.at("?"):
            self.next()
            outer, self.no_in = self.no_in, False
            consequent = self.assignment()
            self.no_in = outer
            self.expect(":")
            return self.done("ConditionalExpression", t, test=left, consequent=consequent, alternate=self.assignment())
        if self.tok.kind == "op" and self.tok.value in _ASSIGN:
            op = self.tok.value
            self.target(left)
            if op not in _ALLOWED_ASSIGN:
                refuse(t, f"Оператор {op} заборонено")
            self.next()
            return self.done("AssignmentExpression", t, operator=op, left=left, right=self.assignment())
        return left

    def done(self, type: str, at: Token, **fields: Any) -> Node:
        return Node(type, at, self.last_end, **fields)

    def binary(self, above: int) -> Node:
        t = self.tok
        left = self.unary()
        while self.tok.kind in ("op", "word"):
            op = self.tok.value
            level = _BINARY.get(op, 0)
            if level <= above or (op == "in" and self.no_in):
                break
            if op not in _LOGICAL and op not in _ALLOWED_BINARY:
                refuse(t, f"Оператор {op} заборонено")
            if op == "**" and left.type == "UnaryExpression" and left.start == t.start:
                syntax(t)
            self.next()
            # ** groups to the right
            right = self.binary(level - 1 if op == "**" else level)
            left = self.done("LogicalExpression" if op in _LOGICAL else "BinaryExpression", t, operator=op, left=left, right=right)
        return left

    def unary(self) -> Node:
        t = self.tok
        if t.kind == "op" and t.value in ("!", "-", "+", "~"):
            if t.value == "~":
                refuse(t, "Оператор ~ заборонено")
            self.next()
            return self.done("UnaryExpression", t, operator=t.value, argument=self.unary())
        if t.kind == "word" and t.value in ("typeof", "void", "delete"):
            refuse(t, f"Оператор {t.value} заборонено")
        if t.kind == "op" and t.value in ("++", "--"):
            self.next()
            argument = self.unary()
            self.target(argument)
            return self.done("UpdateExpression", t, operator=t.value, prefix=True, argument=argument)
        node = self.postfix()
        if self.tok.kind == "op" and self.tok.value in ("++", "--") and not self.tok.newline:
            self.target(node)
            op = self.next().value
            return self.done("UpdateExpression", t, operator=op, prefix=False, argument=node)
        return node

    def postfix(self) -> Node:
        t = self.tok
        node = self.primary()
        while True:
            if self.tok.kind == "template":
                refuse(t, "Теговані шаблони заборонено")
            if self.tok.kind != "op":
                return node
            op = self.tok.value
            if op == "?.":
                refuse(t, "Оператор ?. заборонено")
            if op == ".":
                self.next()
                name = self.next()
                if name.kind not in ("name", "word"):
                    syntax(name)
                node = self.done("MemberExpression", t, object=node, computed=False, property=Node("Identifier", name, name.end, name=name.value))
            elif op == "[":
                self.next()
                outer, self.no_in = self.no_in, False
                prop = self.expression()
                self.no_in = outer
                self.expect("]")
                node = self.done("MemberExpression", t, object=node, computed=True, property=prop)
            elif op == "(":
                self.next()
                arguments = self.items(")")
                node = self.done("CallExpression", t, callee=node, arguments=arguments)
            else:
                return node

    def items(self, close: str) -> list[Node]:
        """arguments of a call or elements of an array"""
        outer, self.no_in = self.no_in, False
        out = []
        while not self.at(close):
            if self.at("..."):
                refuse(self.tok, _NO_SPREAD)
            if close == "]" and self.at(","):
                refuse(self.tok, "Пропуски в масиві заборонено")
            out.append(self.assignment())
            if not self.at(close):
                self.expect(",")
        self.next()
        self.no_in = outer
        return out

    def primary(self) -> Node:
        t = self.tok
        if t.kind == "name":
            return self.identifier()
        if t.kind in ("num", "str"):
            self.next()
            return Node("Literal", t, t.end, value=t.value)
        if t.kind == "template":
            self.next()
            texts, parts = t.value
            expressions = []
            for tokens in parts:
                p = _Parser(tokens, self.scopes, self.functions)
                expressions.append(p.expression())
                if p.tok.kind != "end":
                    syntax(p.tok)
            return Node("TemplateLiteral", t, t.end, texts=texts, expressions=expressions)
        if t.kind == "word":
            if t.value in ("true", "false", "null"):
                self.next()
                return Node("Literal", t, t.end, value={"true": True, "false": False, "null": None}[t.value])
            if t.value == "function":
                return self.function()
            if t.value in _NO_EXPRESSION:
                refuse(t, _NO_EXPRESSION[t.value])
            syntax(t, f"неочікуване слово «{t.value}»")
        if t.kind == "op":
            if t.value == "(":
                self.next()
                outer, self.no_in = self.no_in, False
                node = self.expression()
                self.no_in = outer
                self.expect(")")
                return node
            if t.value == "[":
                self.next()
                elements = self.items("]")
                return self.done("ArrayExpression", t, elements=elements)
            if t.value == "{":
                return self.object()
        syntax(t)

    def object(self) -> Node:
        at = self.next()
        outer, self.no_in = self.no_in, False
        properties = []
        while not self.at("}"):
            t = self.next()
            after = self.tok
            computed = False
            if t.kind == "op" and t.value == "...":
                refuse(t, _NO_SPREAD)
            if t.kind == "op" and t.value == "*":
                refuse(t, _NO_METHODS)
            if t.kind == "op" and t.value == "[":
                computed = True
                key = self.assignment()
                self.expect("]")
            elif t.kind in ("name", "word"):
                if t.value in ("get", "set", "async") and not (after.kind == "op" and after.value in (",", ":", "}", "(")):
                    refuse(t, _NO_METHODS)
                key = Node("Literal", t, t.end, value=t.value)
            elif t.kind in ("str", "num"):
                key = Node("Literal", t, t.end, value=number_text(t.value) if t.kind == "num" else t.value)
            else:
                syntax(t)
            if self.at("("):
                refuse(t, _NO_METHODS)
            if t.kind == "name" and (self.at(",") or self.at("}")):
                value = Node("Identifier", t, t.end, name=t.value)
            else:
                self.expect(":")
                value = self.assignment()
            properties.append(self.done("Property", t, key=key, computed=computed, value=value))
            if not self.at("}"):
                self.expect(",")
        self.next()
        self.no_in = outer
        return self.done("ObjectExpression", at, properties=properties)


def parse_code(code: str) -> Node:
    """Raises CalcError"""
    return _Parser(_Lexer(code).read(), [{}]).program()
