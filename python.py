import time

from rich.console import Console
console = Console(highlight=False)

print = console.print
input = console.input

print("="*30)
print(" [yellow] WELCOME TO THE QUIZ APP [/]:books:")
print("="*30)

name = input("Enter full name: ").strip()

while not name or len(name.split()) < 2:
    name = input("Please enter your full name: ").strip()
first_name = name.split()[0].title()

print(f"[yellow]Welcome {first_name}[/yellow]")
print("Read the questions carefully")
print("Choose the correct option: A, B, C, or D")

time.sleep(5)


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
    print(f"[blue]\nQuestion {question_number}.[/blue]")
    print("="*10)
    print(f"[dark_orange]{item["question"]}[/]")

    for option in item["options"]:
        print(option)

    while True:
        user_answer = input("[yellow]Your answer:[/]").strip().upper()
        if user_answer in ["A", "B", "C", "D"]:
            break
        print("[red_orange]:warning:Enter valid option[]")

    if user_answer == item["answer"]:
        print(f"[green]:white_check_mark:Correct! {item["marks"]} mark(s)[/]")
        score += item["marks"]
    else:
        print(
            f"[red]:x: Wrong! The correct answer is:[/] [green]{item["answer_text"]}[/]")


percentage = (score / total_marks) * 100

if 100 >= percentage >= 80:
    grade = "A"
elif 80 >= percentage >= 70:
    grade = "B"
elif 70 >= percentage >= 60:
    grade = "C"
elif 60 >= percentage >= 50:
    grade = "D"
elif 50 > percentage >= 40:
    grade = "E"
else:
    grade = "F"


match grade:
    case "A":
        remarks = "Excellent"
    case "B":
        remarks = "Remarkable"
    case "C":
        remarks = "Very Good"
    case "D":
        remarks = "Good"
    case "E":
        remarks = "Keep Practicing"
    case _:
        remarks = "Try Again"


print("\n[bold red]END OF QUIZ[/bold red]")
print("="*20)
print("[bold blue]QUIZ RESULTS!!![/]")
print(f"[green]Name[/green]: {name}")
print(f"[green]Score[/green]: {score}/{total_marks}")
print(f"[green]Percentage[/green]: {percentage:.1f}%")
print(f"[green]Grade[/green]: {grade}")
print(f"[blue]Remarks[/blue]: {remarks}")
print("="*20)
