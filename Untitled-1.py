import time

from rich.console import Console

console = Console(highlight=False)

print = console.print
input = console.input

print()
print("="*40)
print("      [bold cyan]WELCOME TO THE QUIZ APP :books:[/]")
print("="*40)

name = input("[orange1]Enter your name: [/]").strip()

while not name:
    name = input("[orange1]Enter your name: [/]")

while len(name.split()) < 2:
    name = input("[orange1]:warning:  Please enter full name: [/]")

first_name = name.split()[0].title()

print(f"\n[bold blue]Welcome {first_name} :wave:[/]")

time.sleep(2)

print("\n[bold red]INSTRUCTIONS!!![/]")
print("="*40)
print("Read the questions carefully.")
print("Choose one of the options: A, B, C, or D")
print("="*40)

time.sleep(4)


print("\n[bold green]Let's get STARTED!!! :rocket:[/]")
time.sleep(2)


quiz = [
    {
        "question": "What is the capital of Ghana?",
        "options": ["A. Kumasi", "B. Accra", "C. Tamale", "D. Cape Coast"],
        "answer": "B",
        "answer_text": "B. Accra",
        "marks": 1
    },
    {
        "question": "What is 5 multiplied by 4?",
        "options": ["A. 10", "B. 15", "C. 20", "D. 25"],
        "answer": "C",
        "answer_text": "C. 20",
        "marks": 1
    },
    {
        "question": "Which language are we learning?",
        "options": ["A. Python", "B. French", "C. Java", "D. C++"],
        "answer": "A",
        "answer_text": "A. Python",
        "marks": 1
    },
    {
        "question": "Which organ pumps blood?",
        "options": ["A. Brain", "B. Kidney", "C. Lungs", "D. Heart"],
        "answer": "D",
        "answer_text": "D. Heart",
        "marks": 1
    },
    {
        "question": "Which function displays output in Python?",
        "options": ["A. input()", "B. print()", "C. int()", "D. float()"],
        "answer": "B",
        "answer_text": "B. print()",
        "marks": 1
    }
]

score = 0
total_marks = sum(item["marks"] for item in quiz)

for question_number, item in enumerate(quiz, start=1):
    print(f"\n[bold yellow]Question {question_number}[/]")
    print("-"*10)
    print(f"[bold]:book:[/] [cyan]{item["question"]}[/]")

    for option in item["options"]:
        print(option)

    while True:
        user_answer = input("[bold magenta]Your answer: [/]").upper()
        if user_answer in ["A", "B", "C", "D"]:
            break
        print("[bold orange1]:warning: Invalid option!!![/]")
