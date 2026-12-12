// Example programs shown in the "Examples" menu.
export const EXAMPLES = [
  {
    name: 'Stack: push and pop',
    code: `stack = []
stack.append(10)
stack.append(20)
stack.append(30)
print("top is", stack[-1])
stack.pop()
stack.pop()
print(stack)`,
  },
  {
    name: 'Queue: enqueue and dequeue',
    code: `from collections import deque

queue = deque()
queue.append("A")
queue.append("B")
queue.append("C")
print(queue.popleft())
queue.append("D")
print(list(queue))`,
  },
  {
    name: 'Linked list',
    code: `class Node:
    def __init__(self, val):
        self.val = val
        self.next = None

head = Node(1)
head.next = Node(2)
head.next.next = Node(3)

cur = head
while cur:
    print(cur.val)
    cur = cur.next`,
  },
  {
    name: 'Binary search tree',
    code: `class Node:
    def __init__(self, key):
        self.key = key
        self.left = None
        self.right = None

def insert(root, key):
    if root is None:
        return Node(key)
    if key < root.key:
        root.left = insert(root.left, key)
    else:
        root.right = insert(root.right, key)
    return root

root = None
for k in [50, 30, 70, 20, 40]:
    root = insert(root, k)
print("tree built")`,
  },
  {
    name: 'Recursion: factorial',
    code: `def factorial(n):
    if n <= 1:
        return 1
    return n * factorial(n - 1)

print(factorial(4))`,
  },
  {
    name: 'Bubble sort',
    code: `nums = [5, 2, 4, 1]
n = len(nums)
for i in range(n):
    for j in range(n - i - 1):
        if nums[j] > nums[j + 1]:
            nums[j], nums[j + 1] = nums[j + 1], nums[j]
print(nums)`,
  },
  {
    name: 'Binary search',
    code: `def binary_search(items, target):
    low = 0
    high = len(items) - 1
    while low <= high:
        mid = (low + high) // 2
        if items[mid] == target:
            return mid
        elif items[mid] < target:
            low = mid + 1
        else:
            high = mid - 1
    return -1

data = [2, 5, 8, 12, 16, 23]
print(binary_search(data, 12))`,
  },
  {
    name: 'Dictionary: word count',
    code: `text = "to be or not to be"
counts = {}
for word in text.split():
    counts[word] = counts.get(word, 0) + 1
print(counts)`,
  },
  {
    name: 'Fibonacci list',
    code: `fib = [0, 1]
for i in range(2, 8):
    fib.append(fib[i - 1] + fib[i - 2])
print(fib)`,
  },
  {
    name: 'Big-O: bubble sort',
    code: `def bubble_sort(nums):
    n = len(nums)
    for i in range(n):
        for j in range(n - i - 1):
            if nums[j] > nums[j + 1]:
                nums[j], nums[j + 1] = nums[j + 1], nums[j]
    return nums

print(bubble_sort([5, 2, 4, 1]))`,
  },
  {
    name: 'Big-O: binary search',
    code: `def binary_search(items, target):
    low = 0
    high = len(items) - 1
    while low <= high:
        mid = (low + high) // 2
        if items[mid] == target:
            return mid
        elif items[mid] < target:
            low = mid + 1
        else:
            high = mid - 1
    return -1

print(binary_search([2, 5, 8, 12, 16, 23], 12))`,
  },
  {
    name: 'Big-O: recursive Fibonacci',
    code: `def fib(n):
    if n <= 1:
        return n
    return fib(n - 1) + fib(n - 2)

print(fib(6))`,
  },
  {
    name: 'Big-O: merge sort',
    code: `def merge_sort(items):
    if len(items) <= 1:
        return items
    mid = len(items) // 2
    left = merge_sort(items[:mid])
    right = merge_sort(items[mid:])
    result = []
    i = 0
    j = 0
    while i < len(left) and j < len(right):
        if left[i] <= right[j]:
            result.append(left[i])
            i += 1
        else:
            result.append(right[j])
            j += 1
    result.extend(left[i:])
    result.extend(right[j:])
    return result

print(merge_sort([5, 2, 4, 1, 3]))`,
  },
  {
    name: 'Error: list index out of range',
    code: `scores = [90, 85, 70]
for i in range(4):
    print(scores[i])`,
  },
  {
    name: 'Input: add two numbers',
    stdin: `Asha
5
7`,
    code: `name = input("Your name: ")
a = int(input("First number: "))
b = int(input("Second number: "))
total = a + b
print("Hello,", name)
print("Sum =", total)`,
  },
  {
    name: 'Input: total of N numbers',
    stdin: `3
10
20
30`,
    code: `n = int(input("How many numbers? "))
total = 0
for i in range(n):
    value = int(input("Number " + str(i + 1) + ": "))
    total = total + value
print("Total =", total)`,
  },
]