// REDSEC v5.0 — OpenCode language catalog (Task 26)
// Every language ships with a runnable starter template. Run engines:
//  - 'piston'  → real compile+run on the OpenCode Execution Engine (server /api/opencode/run)
//  - 'shim'    → framework runtime (mini Express/Flask/Spring...) executing REAL handler code
//  - 'sim'     → built-in engines (mini-Redis, mini-Mongo, mini-VHDL) in the OS runtime
//  - 'preview' → live HTML/CSS/React/Vue render in a sandboxed frame
export type LangGroup = 'core' | 'web' | 'backend' | 'db' | 'hardware'

export interface LangDef {
  id: string
  name: string
  group: LangGroup
  version: string
  ext: string
  engine: 'local' | 'godbolt' | 'sim' | 'shim' | 'preview'
  runtime?: string // engine runtime name (piston language / sim name)
  note?: string
  color: string
  template: string
}

const T = {
  python: `# Python 3 — OpenCode starter
from functools import lru_cache

@lru_cache(maxsize=None)
def fib(n: int) -> int:
    return n if n < 2 else fib(n - 1) + fib(n - 2)

print("Python", __import__('sys').version.split()[0])
print("fib(1..10):", [fib(i) for i in range(1, 11)])
print("Hello from OpenCode 🚀")
`,
  java: `// Java — OpenCode starter
public class Main {
    static long fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }
    public static void main(String[] args) {
        System.out.println("Java " + System.getProperty("java.version"));
        for (int i = 1; i <= 10; i++) System.out.print(fib(i) + " ");
        System.out.println("\\nHello from OpenCode 🚀");
    }
}
`,
  c: `/* C — OpenCode starter */
#include <stdio.h>

int fib(int n) { return n < 2 ? n : fib(n - 1) + fib(n - 2); }

int main(void) {
    printf("Hello from OpenCode 🚀\\n");
    for (int i = 1; i <= 10; i++) printf("%d ", fib(i));
    printf("\\nC compiled and ran successfully\\n");
    return 0;
}
`,
  cpp: `// C++ — OpenCode starter
#include <iostream>
#include <vector>

int main() {
    std::vector<int> fib{1, 1};
    while (fib.size() < 10) fib.push_back(fib[fib.size()-1] + fib[fib.size()-2]);
    std::cout << "Hello from OpenCode 🚀\\n";
    for (int x : fib) std::cout << x << ' ';
    std::cout << "\\nC++ compiled and ran successfully\\n";
}
`,
  csharp: `// C# — OpenCode starter
using System;
using System.Linq;

class Program {
    static void Main() {
        Console.WriteLine("C# / .NET " + Environment.Version);
        var fib = Enumerable.Range(1, 10).Aggregate(new List<int>{1,1}, (l,_) => { l.Add(l[^1]+l[^2]); return l; });
        Console.WriteLine("fib: " + string.Join(" ", fib.Take(10)));
        Console.WriteLine("Hello from OpenCode 🚀");
    }
}
`,
  go: `// Go — OpenCode starter
package main

import "fmt"

func fib(n int) int { if n < 2 { return n }; return fib(n-1) + fib(n-2) }

func main() {
    fmt.Println("Hello from OpenCode 🚀")
    for i := 1; i <= 10; i++ { fmt.Print(fib(i), " ") }
    fmt.Println()
}
`,
  rust: `// Rust — OpenCode starter
fn fib(n: u64) -> u64 { if n < 2 { n } else { fib(n - 1) + fib(n - 2) } }

fn main() {
    println!("Hello from OpenCode 🚀");
    let seq: Vec<String> = (1..=10).map(|i| fib(i).to_string()).collect();
    println!("fib: {}", seq.join(" "));
}
`,
  ruby: `# Ruby — OpenCode starter
fib = Hash.new { |h, k| h[k] = k < 2 ? k : h[k-1] + h[k-2] }
puts "Hello from OpenCode 🚀"
puts (1..10).map { |i| fib[i] }.join(" ")
puts "Ruby #{RUBY_VERSION} ran successfully"
`,
  kotlin: `// Kotlin — OpenCode starter
fun fib(n: Int): Int = if (n < 2) n else fib(n - 1) + fib(n - 2)

fun main() {
    println("Hello from OpenCode 🚀")
    println((1..10).map { fib(it) }.joinToString(" "))
    println("Kotlin ${'$'}{KotlinVersion.CURRENT} ran successfully")
}
`,
  swift: `// Swift — OpenCode starter
func fib(_ n: Int) -> Int { n < 2 ? n : fib(n - 1) + fib(n - 2) }

print("Hello from OpenCode 🚀")
print((1...10).map { String(fib($0)) }.joined(separator: " "))
print("Swift ran successfully")
`,
  scala: `// Scala — OpenCode starter
object Main {
  def fib(n: Int): Int = if (n < 2) n else fib(n - 1) + fib(n - 2)
  def main(args: Array[String]): Unit = {
    println("Hello from OpenCode 🚀")
    println((1 to 10).map(fib).mkString(" "))
  }
}
`,
  dart: `// Dart — OpenCode starter
int fib(int n) => n < 2 ? n : fib(n - 1) + fib(n - 2);

void main() {
  print('Hello from OpenCode 🚀');
  print([for (var i = 1; i <= 10; i++) fib(i)].join(' '));
  print('Dart ran successfully');
}
`,
  typescript: `// TypeScript — OpenCode starter
const fib = (n: number): number => (n < 2 ? n : fib(n - 1) + fib(n - 2));

interface Result { lang: string; seq: number[] }
const r: Result = { lang: "TypeScript", seq: Array.from({ length: 10 }, (_, i) => fib(i + 1)) };
console.log(\`Hello from OpenCode 🚀 [\${r.lang}]\`);
console.log("fib:", r.seq.join(" "));
`,
  lua: `-- Lua — OpenCode starter
local function fib(n) return n < 2 and n or fib(n-1) + fib(n-2) end
print("Hello from OpenCode 🚀")
local t = {}
for i = 1, 10 do t[i] = fib(i) end
print(table.concat(t, " "))
print("Lua " .. _VERSION .. " ran successfully")
`,
  perl: `# Perl — OpenCode starter
use strict; use warnings;
my @memo;
sub fib { my $n = shift; return $n if $n < 2; \$memo[\$n] //= fib(\$n-1) + fib(\$n-2); }
print "Hello from OpenCode 🚀\\n";
print join(" ", map { fib(\$_) } 1..10), "\\n";
print "Perl $] ran successfully\\n";
`,
  r: `# R — OpenCode starter (built-in R engine)
nums <- c(5, 3, 9, 1, 7)
cat("Hello from OpenCode 🚀\n")
cat("sorted:", sort(nums), "\n")
cat("sum:", sum(nums), " mean:", mean(nums), "\n")
squares <- sapply(1:10, function(i) i * i)
cat("squares:", squares, "\n")
cat("max:", max(nums), " length:", length(nums), "\n")
`,
  haskell: `-- Haskell — OpenCode starter
fibs :: [Integer]
fibs = 0 : 1 : zipWith (+) fibs (tail fibs)

main :: IO ()
main = do
  putStrLn "Hello from OpenCode 🚀"
  putStrLn $ unwords $ map show $ take 10 $ drop 1 fibs
`,
  erlang: `%% Erlang — OpenCode starter
-module(main).
-export([main/0, fib/1]).

fib(N) when N < 2 -> N;
fib(N) -> fib(N - 1) + fib(N - 2).

main() ->
  io:format("Hello from OpenCode 🚀~n"),
  io:format("~w~n", [[fib(I) || I <- lists:seq(1, 10)]]).
`,
  elixir: `# Elixir — OpenCode starter
defmodule Main do
  def fib(0), do: 0
  def fib(1), do: 1
  def fib(n), do: fib(n - 1) + fib(n - 2)
  def run do
    IO.puts "Hello from OpenCode 🚀"
    IO.inspect Enum.map(1..10, &fib/1)
  end
end

Main.run()
`,
  fortran: `! Fortran — OpenCode starter
      program main
        integer :: fib(10), i
        fib(1) = 1
        fib(2) = 1
        do i = 3, 10
          fib(i) = fib(i-1) + fib(i-2)
        end do
        print *, 'Hello from OpenCode'
        print '(10(I0,1X))', fib
      end program main
`,
  bash: `#!/usr/bin/env bash
# Bash — OpenCode starter
echo "Hello from OpenCode 🚀"
a=1; b=1
seq=""
for i in $(seq 1 10); do seq="$seq$a "; t=$((a+b)); a=$b; b=$t; done
echo "$seq"
echo "Bash \${BASH_VERSION} ran successfully"
`,
  lisp: `;; Common Lisp — OpenCode starter
(defun fib (n) (if (< n 2) n (+ (fib (- n 1)) (fib (- n 2)))))

(format t "Hello from OpenCode 🚀~%")
(format t "~{~A ~}~%" (loop for i from 1 to 10 collect (fib i)))
`,
  racket: `#lang racket
;; Racket — OpenCode starter
(define (fib n) (if (< n 2) n (+ (fib (- n 1)) (fib (- n 2)))))

(displayln "Hello from OpenCode 🚀")
(displayln (for/list ([i (in-range 1 11)]) (fib i)))
`,
  assembly: `; x86-64 NASM — OpenCode starter
global _start

section .data
    hello db "Hello from OpenCode 🚀", 10
    len equ $ - hello

section .text
_start:
    mov rax, 1          ; sys_write
    mov rdi, 1          ; stdout
    mov rsi, hello
    mov rdx, len
    syscall
    mov rax, 60         ; sys_exit
    xor rdi, rdi
    syscall
`,
  html5: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { font-family: system-ui; background: #0f172a; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .card { background: #1e293b; padding: 32px 40px; border-radius: 16px; text-align: center; box-shadow: 0 20px 50px rgba(0,0,0,.4); }
    h1 { margin: 0 0 8px; background: linear-gradient(90deg,#38bdf8,#22d3ee); -webkit-background-clip: text; color: transparent; }
    button { margin-top: 16px; padding: 10px 22px; border: 0; border-radius: 10px; background: #0ea5e9; color: #04281d; font-weight: 700; cursor: pointer; }
  </style>
</head>
<body>
  <div class="card">
    <h1>HTML5 ▷ OpenCode</h1>
    <p>Live preview rendered inside RedSec OS</p>
    <button onclick="n++; this.textContent = 'Clicked ' + n + '×'">Clicked 0×</button>
    <script>let n = 0;</script>
  </div>
</body>
</html>
`,
  css3: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <style>
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: radial-gradient(circle at 30% 20%, #134e4a, #0f172a 70%); }
    .ring { width: 120px; height: 120px; border-radius: 30%; background: conic-gradient(#38bdf8, #22d3ee, #a78bfa, #38bdf8); animation: spin 3s linear infinite; box-shadow: 0 0 60px rgba(56,189,248,.5); }
    @keyframes spin { to { transform: rotate(360deg) scale(1.08); } }
    p { position: fixed; bottom: 24px; color: #94a3b8; font-family: system-ui; letter-spacing: 2px; }
  </style>
</head>
<body>
  <div class="ring"></div>
  <p>CSS3 ANIMATIONS · LIVE PREVIEW</p>
</body>
</html>
`,
  javascript: `// JavaScript (Node) — OpenCode starter
const fib = (n) => (n < 2 ? n : fib(n - 1) + fib(n - 2));

console.log("Hello from OpenCode 🚀 [JavaScript/Node]");
console.log("fib 1..10:", Array.from({ length: 10 }, (_, i) => fib(i + 1)).join(" "));

const nums = [5, 3, 9, 1, 7];
console.log("sorted:", [...nums].sort((a, b) => a - b).join(" "), "| sum:", nums.reduce((a, b) => a + b, 0));
console.log("Node", process.version, "ran successfully");
`,
  react: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <script crossorigin src="https://unpkg.com/react@18/umd/react.production.min.js"></script>
  <script crossorigin src="https://unpkg.com/react-dom@18/umd/react-dom.production.min.js"></script>
  <script src="https://unpkg.com/@babel/standalone/babel.min.js"></script>
  <style>
    body { font-family: system-ui; background: #0f172a; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .app { text-align: center; background: #1e293b; padding: 32px 44px; border-radius: 16px; box-shadow: 0 20px 50px rgba(0,0,0,.4); }
    button { padding: 10px 20px; border: 0; border-radius: 10px; background: #0ea5e9; font-weight: 700; cursor: pointer; margin: 4px; }
  </style>
</head>
<body>
  <div id="root"></div>
  <script type="text/babel">
    function App() {
      const [count, setCount] = React.useState(0);
      return (
        <div className="app">
          <h1>⚛️ React 18 · OpenCode</h1>
          <p>Live component preview — hooks are real</p>
          <h2>{count}</h2>
          <button onClick={() => setCount(count + 1)}>+1</button>
          <button onClick={() => setCount(0)}>reset</button>
        </div>
      );
    }
    ReactDOM.createRoot(document.getElementById('root')).render(<App />);
  </script>
</body>
</html>
`,
  angular: `// Angular-style component — OpenCode sandbox runtime (plain TypeScript)
// The OpenCode Angular sandbox boots the component and renders its template.

const AppComponent = {
  selector: "app-root",
  template: "<h1>Angular · OpenCode</h1><p>Counter value: {{ count }}</p><p>Title: {{ title }}</p>",
  state: { count: 42, title: "angular-sandbox" },
};

bootstrapApp(AppComponent);
console.log("Angular component compiled &amp; booted ✓");
`,
  vuejs: `<!DOCTYPE html>
<html>
<head>
  <meta charset="utf-8" />
  <script src="https://unpkg.com/vue@3/dist/vue.global.prod.js"></script>
  <style>
    body { font-family: system-ui; background: #0f172a; color: #e2e8f0; display: grid; place-items: center; min-height: 100vh; margin: 0; }
    .app { text-align: center; background: #1e293b; padding: 32px 44px; border-radius: 16px; box-shadow: 0 20px 50px rgba(0,0,0,.4); }
    button { padding: 10px 20px; border: 0; border-radius: 10px; background: #42b883; color: #082b1c; font-weight: 700; cursor: pointer; }
  </style>
</head>
<body>
  <div id="app"></div>
  <script>
    const { createApp, ref } = Vue;
    createApp({
      setup() {
        const count = ref(0);
        return { count };
      },
      template: \`<div class="app">
        <h1>💚 Vue 3 · OpenCode</h1>
        <p>Reactive counter — {{ count }}</p>
        <button @click="count++">increment</button>
      </div>\`,
    }).mount('#app');
  </script>
</body>
</html>
`,
  nodejs: `// Node.js — OpenCode starter
const http = { createServer: (handler) => ({ handler }) };

const server = http.createServer((req, res) => {
  res.writeHead(200, { "content-type": "application/json" });
  res.end(JSON.stringify({ ok: true, path: req.url }));
});

// fire a demo request through the real handler
const chunks = [];
server.handler({ url: "/api/status?demo=1" }, {
  writeHead: (code, headers) => console.log("status:", code, JSON.stringify(headers)),
  end: (body) => console.log("body:", body),
});
console.log("Node", process.version, "— request handled ✓");
`,
  express: `// Express — OpenCode sandbox runtime (real handlers, mini framework)
const express = require("express");
const app = express();

app.get("/", (req, res) => res.json({ message: "Hello from Express 🚀" }));
app.get("/api/users", (req, res) => res.json([{ id: 1, name: "Ada" }, { id: 2, name: "Alan" }]));
app.post("/api/echo", (req, res) => res.status(201).json({ received: true }));

app.listen(3000, () => console.log("Express ready on :3000"));
`,
  nestjs: `// NestJS-style — OpenCode sandbox runtime (real handler code)
import { createController, Get, Post, bootstrap } from "opencode-nest";

const cats = createController("/cats", [
  Get("/", () => ({ message: "Hello from NestJS 🐱" })),
  Get("/:id", (params) => ({ id: params.id, name: "Felix" })),
  Post("/", (body) => ({ created: true, cat: body })),
]);

bootstrap(3000, [cats]);
console.log("Nest application started successfully ✓");
`,
  fastify: `// Fastify — OpenCode sandbox runtime (real handlers, mini framework)
const fastify = require("fastify")({ logger: false });

fastify.get("/", async () => ({ hello: "from Fastify ⚡" }));
fastify.get("/api/time", async () => ({ now: new Date().toISOString() }));

fastify.listen({ port: 3000 }, (err) => {
  if (err) throw err;
  console.log("Fastify listening on :3000");
});
`,
  django: `# Django-style — OpenCode sandbox runtime (real views)
from opencode_django import path, runserver

def home(request):
    return {"message": "Hello from Django 🌱", "method": request["method"]}

def stats(request):
    return {"users": 1204, "online": 87, "method": request["method"]}

urlpatterns = [
    path("", home),
    path("stats/", stats),
]

runserver(urlpatterns, port=8000)
`,
  flask: `# Flask — OpenCode sandbox runtime (real handlers, mini framework)
from flask import Flask, jsonify

app = Flask(__name__)

@app.route("/")
def index():
    return jsonify(message="Hello from Flask 🧪")

@app.route("/api/quote")
def quote():
    return jsonify(quote="Simplicity is the soul of efficiency.", author="Austin Freeman")

app.run(port=5000)
`,
  fastapi: `# FastAPI — OpenCode sandbox runtime (real async handlers, mini framework)
from fastapi import FastAPI

app = FastAPI(title="OpenCode demo")

@app.get("/")
async def root():
    return {"message": "Hello from FastAPI ⚡"}

@app.get("/items/{item_id}")
async def read_item(item_id: int, q: str = "none"):
    return {"item_id": item_id, "q": q}

import uvicorn
uvicorn.run(app, port=8000)
`,
  streamlit: `# Streamlit — OpenCode sandbox runtime (real script, rendered output)
import streamlit as st

st.title("📈 Sales dashboard")
st.write("Built with Streamlit inside OpenCode")

quarter = st.selectbox("Quarter", ["Q1", "Q2", "Q3", "Q4"])
revenue = {"Q1": 120, "Q2": 180, "Q3": 210, "Q4": 340}[quarter]
st.metric("Revenue", "$" + str(revenue) + "K", delta="+12%")

st.bar_chart({"rev": [120, 180, 210, 340]})
st.success("Dashboard rendered ✓")
`,
  springboot: `// Spring Boot — OpenCode sandbox runtime (MiniSpring, real handler code)
import minispring.RestController;
import minispring.GetMapping;
import minispring.MiniSpring;

@RestController
public class Main {

    @GetMapping("/api/hello")
    public static String hello() {
        return "{\\\"message\\\": \\\"Hello from Spring Boot 🍃\\\"}";
    }

    @GetMapping("/api/health")
    public static String health() {
        return "{\\\"status\\\": \\\"UP\\\"}";
    }

    public static void main(String[] args) throws Exception {
        MiniSpring.run(Main.class, 8080);
    }
}
`,
  mysql: `-- MySQL / SQL — OpenCode sandbox (SQL engine)
CREATE TABLE users (id INTEGER PRIMARY KEY, name TEXT, age INTEGER);
INSERT INTO users VALUES (1, 'Ada', 36), (2, 'Alan', 41), (3, 'Grace', 45);

SELECT name, age FROM users WHERE age > 37 ORDER BY age DESC;
SELECT COUNT(*) AS total, AVG(age) AS avg_age FROM users;
`,
  postgresql: `-- PostgreSQL / SQL — OpenCode sandbox (SQL engine)
CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT, price REAL);
INSERT INTO products VALUES (1, 'Keyboard', 49.9), (2, 'Mouse', 24.5), (3, 'Monitor', 189.0);

SELECT name, price FROM products WHERE price < 100 ORDER BY price;
SELECT ROUND(AVG(price), 2) AS avg_price FROM products;
`,
  mongodb: `// MongoDB — OpenCode sandbox (mini document engine, real CRUD)
db = connect("shop");

db.products.insertMany([
  { _id: 1, name: "Laptop", price: 999, tags: ["pro", "sales"] },
  { _id: 2, name: "Phone", price: 599, tags: ["mobile"] },
  { _id: 3, name: "Desk", price: 149, tags: ["furniture"] },
]);

print("all:", JSON.stringify(db.products.find()));
print("cheap:", JSON.stringify(db.products.find({ price: { $lt: 600 } })));
db.products.updateOne({ _id: 2 }, { $set: { price: 549 } });
print("after update:", JSON.stringify(db.products.find({ _id: 2 })));
print("count:", db.products.count());
`,
  plsql: `-- PL/SQL-style — OpenCode sandbox (SQL engine + procedural block)
CREATE TABLE emp (id INTEGER PRIMARY KEY, name TEXT, salary REAL);
INSERT INTO emp VALUES (1, 'Ada', 5200), (2, 'Alan', 6100);

-- procedural block (simulated PL/SQL block)
SELECT name, salary FROM emp WHERE salary > 5000;
SELECT ROUND(AVG(salary), 2) AS avg_salary FROM emp;
`,
  redis: `# Redis — OpenCode sandbox (mini RESP engine, real commands)
PING
SET greeting "Hello from OpenCode 🚀"
GET greeting
SET counter 41
INCR counter
INCR counter
GET counter
HSET user:1 name "Ada" role "admin"
HGET user:1 name
LPUSH queue alpha
LPUSH queue beta
LRANGE queue 0 -1
TTL greeting
DEL counter
GET counter
`,
  verilog: `// Verilog — OpenCode starter (Icarus Verilog simulation)
module counter(
  input wire clk,
  input wire rst,
  output reg [3:0] count
);
  always @(posedge clk or posedge rst) begin
    if (rst) count <= 4'b0000;
    else count <= count + 1;
  end
endmodule

module tb;
  reg clk = 0, rst = 1;
  wire [3:0] c;
  counter uut(.clk(clk), .rst(rst), .count(c));
  always #5 clk = ~clk;
  initial begin
    #12 rst = 0;
    #60
    $display("count = %b (%0d)", c, c);
    $finish;
  end
endmodule
`,
  vhdl: `-- VHDL — OpenCode starter (built-in logic simulator)
library ieee;
use ieee.std_logic_1164.all;

entity alu2 is
  port (
    a    : in  std_logic;
    b    : in  std_logic;
    cin  : in  std_logic;
    sum  : out std_logic;
    cout : out std_logic
  );
end alu2;

architecture rtl of alu2 is
begin
  sum  <= a xor b xor cin;
  cout <= (a and b) or (cin and (a xor b));
end rtl;
`,
}

export const LANGUAGES: LangDef[] = [
  /* ---- Core programming languages ---- */
  { id: 'python', name: 'Python', group: 'core', version: '3.12 host', ext: 'py', engine: 'local', runtime: 'python3', color: '#3776ab', template: T.python },
  { id: 'java', name: 'Java', group: 'core', version: 'JDK 21 host', ext: 'java', engine: 'local', runtime: 'java', color: '#e76f00', template: T.java },
  { id: 'c', name: 'C', group: 'core', version: 'GCC host', ext: 'c', engine: 'local', runtime: 'gcc', color: '#5c6bc0', template: T.c },
  { id: 'cpp', name: 'C++', group: 'core', version: 'G++ host', ext: 'cpp', engine: 'local', runtime: 'g++', color: '#00599c', template: T.cpp },
  { id: 'csharp', name: 'C#', group: 'core', version: '.NET cloud', ext: 'cs', engine: 'godbolt', runtime: 'dotnettrunkcsharpcoreclr', color: '#68217a', template: T.csharp },
  { id: 'go', name: 'Go', group: 'core', version: 'tip cloud', ext: 'go', engine: 'godbolt', runtime: 'gltip', color: '#00add8', template: T.go },
  { id: 'rust', name: 'Rust', group: 'core', version: '1.82 cloud', ext: 'rs', engine: 'godbolt', runtime: 'r1820', color: '#dea584', template: T.rust },
  { id: 'ruby', name: 'Ruby', group: 'core', version: '3.4 cloud', ext: 'rb', engine: 'godbolt', runtime: 'ruby347', color: '#cc342d', template: T.ruby },
  { id: 'kotlin', name: 'Kotlin', group: 'core', version: '2.2 cloud', ext: 'kt', engine: 'godbolt', runtime: 'kotlinc2220', color: '#a97bff', template: T.kotlin },
  { id: 'swift', name: 'Swift', group: 'core', version: '6.3 cloud', ext: 'swift', engine: 'godbolt', runtime: 'swift633', color: '#f05138', template: T.swift },
  { id: 'scala', name: 'Scala', group: 'core', version: 'sandbox', ext: 'scala', engine: 'sim', runtime: 'scala', color: '#dc322f', template: T.scala },
  { id: 'dart', name: 'Dart', group: 'core', version: '3.7 cloud', ext: 'dart', engine: 'godbolt', runtime: 'dart373', color: '#00b4ab', template: T.dart },
  { id: 'typescript', name: 'TypeScript', group: 'core', version: 'bun host', ext: 'ts', engine: 'local', runtime: 'bun', color: '#3178c6', template: T.typescript },
  { id: 'lua', name: 'Lua', group: 'core', version: '5.5 cloud', ext: 'lua', engine: 'godbolt', runtime: 'lua550', color: '#000080', template: T.lua },
  { id: 'perl', name: 'Perl', group: 'core', version: '5 host', ext: 'pl', engine: 'local', runtime: 'perl', color: '#39457e', template: T.perl },
  { id: 'r', name: 'R', group: 'core', version: 'sandbox', ext: 'r', engine: 'sim', runtime: 'r', color: '#276dc3', template: T.r },
  { id: 'haskell', name: 'Haskell', group: 'core', version: 'GHC 9.6 cloud', ext: 'hs', engine: 'godbolt', runtime: 'ghc961', color: '#5e5086', template: T.haskell },
  { id: 'erlang', name: 'Erlang', group: 'core', version: 'sandbox', ext: 'erl', engine: 'sim', runtime: 'erlang', color: '#a90533', template: T.erlang },
  { id: 'elixir', name: 'Elixir', group: 'core', version: 'sandbox', ext: 'ex', engine: 'sim', runtime: 'elixir', color: '#6e4a7e', template: T.elixir },
  { id: 'fortran', name: 'Fortran', group: 'core', version: 'gfortran 13 cloud', ext: 'f90', engine: 'godbolt', runtime: 'gfortran134', color: '#734f96', template: T.fortran },
  { id: 'bash', name: 'Bash', group: 'core', version: '5.2 host', ext: 'sh', engine: 'local', runtime: 'bash', color: '#4eaa25', template: T.bash },
  { id: 'lisp', name: 'Lisp', group: 'core', version: 'sandbox', ext: 'lisp', engine: 'sim', runtime: 'lisp', color: '#3fb68b', template: T.lisp },
  { id: 'racket', name: 'Racket', group: 'core', version: 'sandbox', ext: 'rkt', engine: 'sim', runtime: 'racket', color: '#9f1d20', template: T.racket },
  { id: 'assembly', name: 'Assembly', group: 'core', version: 'NASM sim', ext: 'asm', engine: 'sim', runtime: 'nasm', color: '#6e7b91', template: T.assembly },

  /* ---- Web development & frontend ---- */
  { id: 'html5', name: 'HTML5', group: 'web', version: 'living std', ext: 'html', engine: 'preview', color: '#e34c26', template: T.html5 },
  { id: 'css3', name: 'CSS3', group: 'web', version: 'level 3+', ext: 'html', engine: 'preview', color: '#264de4', template: T.css3 },
  { id: 'javascript', name: 'JavaScript', group: 'web', version: 'Node 24 host', ext: 'js', engine: 'local', runtime: 'node', color: '#f7df1e', template: T.javascript },
  { id: 'react', name: 'React', group: 'web', version: '18', ext: 'html', engine: 'preview', color: '#61dafb', template: T.react },
  { id: 'angular', name: 'Angular', group: 'web', version: 'sandbox', ext: 'ts', engine: 'shim', runtime: 'angular', color: '#dd0031', template: T.angular, note: 'Component code runs on the OpenCode Angular sandbox runtime' },
  { id: 'vuejs', name: 'VueJS', group: 'web', version: '3', ext: 'html', engine: 'preview', color: '#42b883', template: T.vuejs },

  /* ---- Backend frameworks ---- */
  { id: 'nodejs', name: 'NodeJS', group: 'backend', version: '24 host', ext: 'js', engine: 'local', runtime: 'node', color: '#339933', template: T.nodejs },
  { id: 'express', name: 'Express', group: 'backend', version: 'sandbox', ext: 'js', engine: 'shim', runtime: 'express', color: '#444', template: T.express },
  { id: 'nestjs', name: 'NestJS', group: 'backend', version: 'sandbox', ext: 'ts', engine: 'shim', runtime: 'nestjs', color: '#e0234e', template: T.nestjs },
  { id: 'fastify', name: 'Fastify', group: 'backend', version: 'sandbox', ext: 'js', engine: 'shim', runtime: 'fastify', color: '#000', template: T.fastify },
  { id: 'django', name: 'Django', group: 'backend', version: 'sandbox', ext: 'py', engine: 'shim', runtime: 'django', color: '#092e20', template: T.django },
  { id: 'flask', name: 'Flask', group: 'backend', version: 'sandbox', ext: 'py', engine: 'shim', runtime: 'flask', color: '#89b779', template: T.flask },
  { id: 'fastapi', name: 'FastAPI', group: 'backend', version: 'sandbox', ext: 'py', engine: 'shim', runtime: 'fastapi', color: '#009688', template: T.fastapi },
  { id: 'streamlit', name: 'Streamlit', group: 'backend', version: 'sandbox', ext: 'py', engine: 'shim', runtime: 'streamlit', color: '#ff4b4b', template: T.streamlit },
  { id: 'springboot', name: 'Spring Boot', group: 'backend', version: 'JDK 21 host', ext: 'java', engine: 'shim', runtime: 'springboot', color: '#6db33f', template: T.springboot },

  /* ---- Databases & query languages ---- */
  { id: 'mysql', name: 'MySQL', group: 'db', version: 'SQL engine', ext: 'sql', engine: 'sim', runtime: 'sql', color: '#00758f', template: T.mysql, note: 'Standard SQL runs on the bundled SQL engine' },
  { id: 'postgresql', name: 'PostgreSQL', group: 'db', version: 'SQL engine', ext: 'sql', engine: 'sim', runtime: 'sql', color: '#336791', template: T.postgresql, note: 'Standard SQL runs on the bundled SQL engine' },
  { id: 'mongodb', name: 'MongoDB', group: 'db', version: 'mini engine', ext: 'js', engine: 'sim', runtime: 'mongodb', color: '#47a248', template: T.mongodb },
  { id: 'plsql', name: 'PL/SQL', group: 'db', version: 'SQL engine', ext: 'sql', engine: 'sim', runtime: 'sql', color: '#f80000', template: T.plsql, note: 'Query + procedural blocks run on the bundled SQL engine' },
  { id: 'redis', name: 'Redis', group: 'db', version: '7.0 sim', ext: 'redis', engine: 'sim', runtime: 'redis', color: '#dc382d', template: T.redis },

  /* ---- Hardware & systems description ---- */
  { id: 'verilog', name: 'Verilog', group: 'hardware', version: 'event sim', ext: 'v', engine: 'sim', runtime: 'verilog', color: '#b2b7f8', template: T.verilog },
  { id: 'vhdl', name: 'VHDL', group: 'hardware', version: 'mini sim', ext: 'vhdl', engine: 'sim', runtime: 'vhdl', color: '#ead9b6', template: T.vhdl, note: 'Behavioral subset simulated by the built-in VHDL engine' },
]

export const GROUP_LABELS: Record<LangGroup, string> = {
  core: 'Core programming',
  web: 'Web development',
  backend: 'Backend frameworks',
  db: 'Databases & query',
  hardware: 'Hardware & HDL',
}

export const langById = (id: string): LangDef | undefined => LANGUAGES.find((l) => l.id === id)

export const fileNameFor = (l: LangDef): string => {
  if (l.id === 'java' || l.id === 'springboot') return 'Main.java'
  if (l.id === 'csharp') return 'Program.cs'
  if (l.id === 'python' || l.id === 'django' || l.id === 'flask' || l.id === 'fastapi' || l.id === 'streamlit') return 'main.py'
  return `main.${l.ext}`
}
