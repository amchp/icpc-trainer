// Public topic names are also the values in new links. Keep the original judge
// labels as aliases so existing links and snapshots need no migration.
const aliases = new Map<string, string[]>([
  ["Binary Search", ["Lower Bound", "Upper Bound"]],
  ["Bit Manipulation", ["Bitmasks", "Bitmask", "Bitwise", "XOR"]],
  ["Brute Force", ["Brute-Force Search", "Backtracking", "Enumeration", "Algorithm X", "Dancing Links"]],
  ["Chinese Remainder Theorem", ["CRT"]],
  ["Combinatorics", ["Permutations", "Combinations", "Inclusion-Exclusion Principle", "Pigeonhole Principle"]],
  ["Communication", ["Communication Protocols"]],
  ["Constructive Algorithms", ["Construction"]],
  ["Data Structures", [
    "Segment Tree", "Fenwick Tree", "Binary Indexed Tree", "Stack", "Queue", "Heap", "Priority Queue", "Heap (Priority Queue)",
    "Monotonic Queue", "Monotonic Stack", "Linked List", "Doubly-Linked List", "Ordered Set", "Sparse Table",
    "Treap", "Trie", "Splay Tree", "Range Minimum/Maximum Query", "RMQ", "Persistent Data Structure",
    "Li Chao Tree", "K-D Tree", "Sqrt Decomposition", "Prefix Sum", "Data Stream", "Range Query"
  ]],
  ["Disjoint Set Union", ["DSU", "Union-Find", "Disjoint Sets"]],
  ["Divide and Conquer", ["D&C"]],
  ["Dynamic Programming", [
    "DP", "Memoization", "Memoisation", "Knapsack", "Knapsack Problem", "0-1 Knapsack", "Complete Knapsack",
    "Mixed Knapsack", "Multiple Knapsack", "DP on Trees", "LIS", "LCS", "Longest Increasing Subsequence",
    "Longest Common Subsequence"
  ]],
  ["Expression Parsing", ["Parsing", "Infix", "Postfix"]],
  ["Fast Fourier Transform", ["FFT", "Convolution"]],
  ["Game Theory", ["Games", "Nim Game", "Minimax", "Sprague–Grundy Theorem", "Impartial Game", "Zero-Sum Game"]],
  ["Geometry", ["Convex Hull", "Polygons", "Minimum Enclosing Circle", "Nearest Pair of Points", "Triangulation", "Sweep Line"]],
  ["Graph Matching", ["Graph Matchings", "Bipartite Matching", "Hungarian Algorithm", "Matching (Graph)", "Maximum Matching", "Perfect Matching"]],
  ["Graph Traversal", ["DFS", "BFS", "DFS and Similar", "Flood Fill", "Depth-First Search", "Breadth-First Search", "Bidirectional Search"]],
  ["Graph Theory", [
    "Graphs", "Topological Sort", "Minimum Spanning Tree", "MST", "Kruskal's Algorithm", "Prim's Algorithm",
    "Borůvka's Algorithm", "Directed Acyclic Graph", "DAG", "Articulation Point", "Biconnected Component",
    "Bipartite Graph", "Bridge (Graph)", "Eulerian Circuit", "Eulerian Graph", "Eulerian Path", "Semi-Eulerian Graph",
    "Graph Coloring", "Hamiltonian Path", "Planar Graph", "Strongly Connected Component", "Tarjan's SCC Algorithm",
    "Kosaraju's Algorithm"
  ]],
  ["Greedy Algorithms", ["Greedy"]],
  ["Hashing", ["Hash Table", "Hash Map", "Rolling Hash", "Hash Function"]],
  ["Implementation", ["Simulation", "Design", "Iterator"]],
  ["Interactive Problems", ["Interactive"]],
  ["Mathematics", ["Math", "Arithmetic", "Algebra", "Linear Algebra", "Newton's Method"]],
  ["Matrices", ["Matrix", "Matrix Exponentiation"]],
  ["Meet in the Middle", ["Meet-in-the-middle", "MITM"]],
  ["Network Flow", [
    "Flows", "Max Flow", "Min Cut", "Dinic's Algorithm", "Maximum Flow", "Flow Network", "Minimum Cut",
    "Minimum-Cost Flow", "Edmonds–Karp Algorithm", "MPM Algorithm", "Push-Relabel Algorithm", "Successive Shortest Path Algorithm"
  ]],
  ["Number Theory", [
    "GCD", "LCM", "Primes", "Sieve Theory", "Prime Number Sieve", "Primality Test", "Prime Factorization",
    "Greatest Common Divisor", "Least Common Multiple", "Euclidean Algorithm", "Extended Euclidean Algorithm",
    "Bézout's Lemma", "Euler's Theorem", "Euler's Totient Function", "Fermat's Little Theorem"
  ]],
  ["Probability", ["Probabilities", "Expected Value", "Probability and Statistics", "Rejection Sampling", "Reservoir Sampling"]],
  ["Scheduling", ["Schedules", "Job Scheduling"]],
  ["Shortest Paths", ["Shortest Path", "Dijkstra's Algorithm", "Bellman–Ford Algorithm", "Floyd–Warshall Algorithm", "0-1 BFS", "K Shortest Path", "A* Search"]],
  ["Sorting", ["Sortings", "Sort", "Merge Sort", "Quicksort", "Radix Sort", "Bucket Sort", "Counting Sort", "Bubble Sort", "Timsort", "Tournament Sort", "Quickselect"]],
  ["String Algorithms", [
    "Strings", "String", "KMP", "Z Algorithm", "Pattern Matching", "String Matching", "Knuth–Morris–Pratt Algorithm",
    "Aho–Corasick Algorithm", "Boyer–Moore String-Search Algorithm", "Manacher", "Bracket Sequences",
    "Palindromic Tree", "Lyndon Factorization", "Lexicographically Minimal String Rotation"
  ]],
  ["String Suffix Structures", ["Suffix Array", "Suffix Tree", "Suffix Automaton"]],
  ["Ternary Search", ["Unimodal Search"]],
  ["Trees", ["Tree", "Binary Tree", "Binary Search Tree", "BST", "LCA", "Binary Lifting", "Lowest Common Ancestor", "Cartesian Tree"]],
  ["Two Pointers", ["Sliding Window", "Fast and Slow Pointers", "Floyd's Cycle Finding Algorithm"]],
  ["2-Satisfiability", ["2-SAT", "Boolean Satisfiability"]]
]);

const names = new Map<string, string>();
for (const [name, terms] of aliases) {
  for (const term of [name, ...terms]) names.set(term.toLowerCase(), name);
}

export function problemTopic(tag: string) {
  return names.get(tag.toLowerCase());
}

// Unmapped topics are still usable in old links, but never offered as new public filters.
export function matchesProblemTags(tags: readonly string[] | null | undefined, selected: readonly string[]) {
  return !selected.length || !!tags?.some(tag => {
    const key = problemTopic(tag) ?? tag.toLowerCase();
    return selected.some(value => (problemTopic(value) ?? value.toLowerCase()) === key);
  });
}

function searchKey(text: string) {
  return text.toLowerCase().normalize("NFD").replace(/\p{M}|[\s'’_–-]/gu, "").replace("programing", "programming");
}

export function searchProblemTopics(tags: readonly { name: string }[], search: string) {
  const term = searchKey(search);
  // An exact abbreviation like LIS should not surface incidental matches like Linked List.
  const exact = problemTopic(search.trim());
  return tags.flatMap<{ name: string; alias?: string }>(({ name }) => {
    if (exact && exact !== problemTopic(name)) return [];
    if (searchKey(name).includes(term)) return [{ name }];
    const alias = aliases.get(name)?.find(value =>
      searchKey(value).startsWith(term) || value.toLowerCase().split(" ").some(word => word.startsWith(term)));
    return alias ? [{ name, alias }] : [];
  });
}
