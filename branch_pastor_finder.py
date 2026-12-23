"""Ashanti Church Branch Pastor Finder.
Run: python branch_pastor_finder.py
Terminal mode: python branch_pastor_finder.py --terminal
Self-test: python branch_pastor_finder.py --test
Optional speech: python -m pip install pyttsx3
Records transcribed from the original Scratch code explanation (August 2026).
"""

import difflib
import sys
import threading

# The original Scratch branch and pastor lists, combined into one dictionary.
BRANCHES = {
    "Afari": "Pastor Kwame Asumadu",
    "Agogo": "Pastor Kofi Baafi",
    "Akomadan": "Elder Kwame Mensah",
    "Akropong": "Elder Kwame Ansong",
    "Atobiase": "Elder Yaw Aboagye",
    "Atonsu": "Elder Safo Ntim",
    "Bantama": "Elder Yaw Frimpong",
    "Bekwai": "Elder Samuel Adjei",
    "Bibiani": "Pastor Kwabena Tawiah",
    "Bompata": "Pastor Osei Kwadwo",
    "Bremen": "Elder Michael Boahen",
    "Dompoase": "Pastor Kwame Duker",
    "Dunkwa": "Elder Stephen Obeng Mensah",
    "Ejisu": "Elder Ing. Seth Owusu Ansah",
    "Fumso": "Elder Emmanuel Okyere",
    "Juaben": "Elder Ing. Seth Owusu Ansah",
    "Juaso": "Pastor Kwasi Damoah",
    "KNUST": "Elder Nana Otuo Acheampong",
    "Konongo": "Pastor Kwasi Damoah",
    "Kumawu": "Elder Yaw Agyemang",
    "Kwadaso": "Elder Yaw Nyanor",
    "Mampong": "Elder Kwabena Bona",
    "Mantukwa": "Pastor Ofosu Asamoah",
    "New Edubiase": "Elder Emmanuel Okyere",
    "New Tafo": "Pastor Edumadze Nkrumah",
    "Nkenkaasu": "Elder Kwame Mensah",
    "Obuasi": "Pastor Ebenezer Donkoh",
    "Offinso": "Pastor Ofosu Asamoah",
    "Old Tafo": "Pastor Adu Poku",
    "Pease": "Elder Kwadwo Asumadu",
    "Poano": "Elder Samuel Adjei",
    "Subriso": "Elder Yaw Aboagye",
    "Takorase": "Elder Frank Asare",
}

CONTACTS = {
    "Afari": "",
    "Agogo": "",
    "Akomadan": "",
    "Akropong": "",
    "Atobiase": "",
    "Atonsu": "0245528203",
    "Bantama": "",
    "Bekwai": "0246275913",
    "Bibiani": "",
    "Bompata": "",
    "Bremen": "",
    "Dompoase": "0242337039",
    "Dunkwa": "",
    "Ejisu": "",
    "Fumso": "",
    "Juaben": "",
    "Juaso": "",
    "KNUST": "",
    "Konongo": "",
    "Kumawu": "",
    "Kwadaso": "",
    "Mampong": "",
    "Mantukwa": "",
    "New Edubiase": "",
    "New Tafo": "",
    "Nkenkaasu": "",
    "Obuasi": "0542967371",
    "Offinso": "",
    "Old Tafo": "0243265838",
    "Pease": "",
    "Poano": "0246275913",
    "Subriso": "",
    "Takorase": "0546541077",
}


def get_contact(branch):
    """Return the contact number for a branch, or None."""
    return CONTACTS.get(branch, "").strip() or "Not available"


def normalize(text):
    """Ignore capital letters and unnecessary spaces."""
    return " ".join(text.casefold().split())


def find_pastor(typed_branch):
    """Return (branch number, official saved name, pastor), or None."""
    # enumerate starts at 1, just like Scratch list positions.
    for index, (branch, pastor) in enumerate(BRANCHES.items(), start=1):
        if normalize(typed_branch) == normalize(branch):
            return index, branch, pastor
    return None


def suggest_branches(typed_branch):
    names = {normalize(branch): branch for branch in BRANCHES}
    matches = difflib.get_close_matches(
        normalize(typed_branch), names, n=3, cutoff=0.6)
    return [names[match] for match in matches]


def terminal_mode():
    print("\nASHANTI CHURCH BRANCH PASTOR FINDER")
    print("Akwaaba! Welcome. Enter a branch name to find its pastor.")
    print("Enter :list to see all branches or :quit to exit.\n")
    while True:
        try:
            typed_branch = input("Enter branch name: ").strip()
        except (EOFError, KeyboardInterrupt):
            print("\nGoodbye!")
            break
        if typed_branch.casefold() == ":quit":
            print("Goodbye!")
            break
        if typed_branch.casefold() == ":list":
            print(", ".join(BRANCHES))
            continue
        if not typed_branch:
            print("Please enter a branch name.")
            continue
        result = find_pastor(typed_branch)
        if result:
            number, branch, pastor = result
            print(
                f"Branch number: {number}\nBranch: {branch}\nPastor in charge: {pastor}\n")
        else:
            print("Sorry, that branch was not found.")
            suggestions = suggest_branches(typed_branch)
            if suggestions:
                print("Did you mean: " + ", ".join(suggestions) + "?")


def graphical_mode():
    import tkinter as tk
    from tkinter import ttk
    from queue import Queue, Empty

    navy, gold, green = "#112B42", "#EBC87B", "#246848"
    white, pale = "#FFFFFF", "#EDF2F4"
    root = tk.Tk()
    root.title("Ashanti Church Branch Pastor Finder")
    root.geometry("760x650")
    root.minsize(580, 600)
    root.configure(bg=navy)
    style = ttk.Style(root)
    style.theme_use("clam")
    style.configure("TCombobox", padding=8)
    style.configure("Load.Horizontal.TProgressbar", background=gold,
                    troughcolor="#355369", bordercolor=navy, lightcolor=gold, darkcolor=gold)
    current = None
    speech_busy = False
    speech_results = Queue()

    def clear_screen():
        for widget in root.winfo_children():
            widget.destroy()

    def button(parent, text, command, background=green, foreground=white):
        return tk.Button(parent, text=text, command=command, font=("Arial", 12, "bold"), bg=background, fg=foreground, activebackground=background, activeforeground=foreground, relief="flat", cursor="hand2", padx=18, pady=10)

    def splash():
        clear_screen()
        panel = tk.Frame(root, bg=navy)
        panel.pack(expand=True, fill="both", padx=48, pady=50)
        tk.Label(panel, text="ASHANTI CHURCH", font=(
            "Arial", 17, "bold"), fg=gold, bg=navy).pack(pady=(45, 10))
        tk.Label(panel, text="Branch Pastor Finder", font=(
            "Arial", 30, "bold"), fg=white, bg=navy, wraplength=500).pack(pady=10)
        tk.Label(panel, text="Akwaaba!  Welcome.", font=(
            "Arial", 17), fg=pale, bg=navy).pack(pady=20)
        progress = ttk.Progressbar(
            panel, maximum=100, style="Load.Horizontal.TProgressbar")
        progress.pack(fill="x", pady=(35, 12))
        status = tk.Label(panel, text="Loading... 0%",
                          font=("Arial", 12), fg=pale, bg=navy)
        status.pack()
        start = button(panel, "START", main_screen, gold, navy)

        def load_step(percent=10):
            progress["value"] = percent
            status.config(text=f"Loading... {percent}%")
            if percent < 100:
                root.after(90, lambda: load_step(percent + 10))
            else:
                status.config(text=f"Ready • {len(BRANCHES)} branches")
                start.pack(pady=25)
                start.focus_set()
        root.after(90, load_step)

    def main_screen():
        nonlocal current
        current = None
        clear_screen()
        header = tk.Frame(root, bg=navy)
        header.pack(fill="x", padx=28, pady=(22, 14))
        tk.Label(header, text="ASHANTI CHURCH", fg=gold, bg=navy,
                 font=("Arial", 12, "bold")).pack(anchor="w")
        tk.Label(header, text="Branch Pastor Finder", fg=white,
                 bg=navy, font=("Arial", 25, "bold")).pack(anchor="w")
        tk.Label(header, text="Akwaaba! Find the pastor or elder in charge of a branch.", fg=pale,
                 bg=navy, font=("Arial", 11), wraplength=510, justify="left").pack(anchor="w", pady=(7, 0))
        panel = tk.Frame(root, bg=white, padx=22, pady=18)
        panel.pack(fill="both", expand=True, padx=28, pady=(0, 22))
        tk.Label(panel, text="Enter or select a branch name", bg=white,
                 fg=navy, font=("Arial", 12, "bold")).pack(anchor="w")
        entry = ttk.Combobox(panel, values=list(BRANCHES),
                             font=("Arial", 14), state="normal")
        entry.pack(fill="x", pady=(8, 10))
        actions = tk.Frame(panel, bg=white)
        actions.pack(fill="x")
        button(actions, "Find pastor", lambda: search()).pack(side="left")
        button(actions, "Clear", lambda: reset(),
               pale, navy).pack(side="left", padx=8)
        board = tk.Frame(panel, bg="#172E29", padx=18, pady=17)
        board.pack(fill="both", expand=True, pady=(18, 10))
        number_label = tk.Label(board, text="BRANCH DIRECTORY",
                                bg="#172E29", fg=gold, font=("Arial", 11, "bold"))
        number_label.pack(pady=(5, 8))
        branch_label = tk.Label(board, text="Ready to search", bg="#172E29", fg=white, font=(
            "Arial", 25, "bold"), wraplength=430)
        branch_label.pack(pady=6)
        pastor_label = tk.Label(board, text="Your result will appear here.",
                                bg="#172E29", fg=pale, font=("Arial", 16), wraplength=430)
        pastor_label.pack(pady=6)
        contact_label = tk.Label(board, text="", bg="#172E29", fg=gold, font=(
            "Arial", 15, "bold"), wraplength=430)
        contact_label.pack(pady=6)
        message = tk.Label(panel, text=f"{len(BRANCHES)} saved branches • Search ignores letter case.",
                           bg=white, fg="#40576A", font=("Arial", 10), wraplength=470, justify="left")
        message.pack(anchor="w", pady=3)
        bottom = tk.Frame(panel, bg=white)
        bottom.pack(fill="x", pady=(8, 0))

        def reset():
            nonlocal current
            current = None
            entry.set("")
            number_label.config(text="BRANCH DIRECTORY")
            branch_label.config(text="Ready to search")
            pastor_label.config(text="Your result will appear here.")
            message.config(
                text=f"{len(BRANCHES)} saved branches • Search ignores letter case.")
            speak_button.config(state="disabled")
            entry.focus_set()
            contact_label.config(text="")

        def search():
            nonlocal current
            typed = entry.get().strip()
            current = find_pastor(typed) if typed else None
            if current:
                number, branch, pastor = current
                number_label.config(
                    text=f"BRANCH {number:02d} / {len(BRANCHES)}")
                branch_label.config(text=branch.upper())
                pastor_label.config(text=pastor)
                contact_label.config(text=f"Contact: {get_contact(branch)}")
                message.config(
                    text="Match found. Select Read aloud to announce the result.")
                speak_button.config(
                    state="normal" if not speech_busy else "disabled")
            else:
                number_label.config(text="SEARCH RESULT")
                branch_label.config(
                    text="Branch not found" if typed else "Enter a branch name")
                pastor_label.config(
                    text="Please check the spelling and try again." if typed else "Type or select a branch above.")
                options = suggest_branches(typed) if typed else []
                message.config(text="Did you mean: " + ", ".join(options) +
                               "?" if options else "Choose a name from the dropdown list.")
                speak_button.config(state="disabled")
                contact_label.config(text="")

        def read_aloud():
            nonlocal speech_busy
            if not current or speech_busy:
                return
            _, branch, pastor = current
            sentence = f"The pastor or elder in charge of {branch} branch is {pastor}."
            speech_busy = True
            speak_button.config(state="disabled")
            message.config(text="Reading the result aloud...")

            def worker():
                try:
                    import pyttsx3
                    engine = pyttsx3.init()
                    engine.setProperty("rate", 145)
                    engine.say(sentence)
                    engine.runAndWait()
                    speech_results.put("Announcement complete.")
                except ImportError:
                    speech_results.put(
                        "For speech, run: python -m pip install pyttsx3")
                except Exception:
                    speech_results.put(
                        "Speech is unavailable. Check your computer's text-to-speech setup.")
            threading.Thread(target=worker, daemon=True).start()
            poll_speech()

        def poll_speech():
            nonlocal speech_busy
            try:
                result = speech_results.get_nowait()
            except Empty:
                root.after(120, poll_speech)
                return
            speech_busy = False
            if current:
                message.config(text=result)
                speak_button.config(state="normal")

        speak_button = button(bottom, "Read aloud", read_aloud, gold, navy)
        speak_button.pack(side="left")
        speak_button.config(state="disabled")
        button(bottom, "Exit", root.destroy, pale, navy).pack(side="right")
        entry.bind("<Return>", lambda event: search())
        entry.focus_set()

    splash()
    root.mainloop()


def self_test():
    assert len(BRANCHES) == 33
    for number, (branch, pastor) in enumerate(BRANCHES.items(), start=1):
        assert find_pastor(branch) == (number, branch, pastor)
        assert find_pastor("  " + branch.upper() +
                           "  ") == (number, branch, pastor)
    assert find_pastor("new    tafo") == (
        25, "New Tafo", "Pastor Edumadze Nkrumah")
    assert find_pastor("not a branch") is None
    assert find_pastor("") is None
    assert "Obuasi" in suggest_branches("Obuas")
    print("All search tests passed: 33 records, letter case, spaces, invalid inputs and suggestions.")


if __name__ == "__main__":
    if "--test" in sys.argv:
        self_test()
    elif "--terminal" in sys.argv:
        terminal_mode()
    else:
        try:
            graphical_mode()
        except ImportError as error:
            print(
                f"GUI unavailable ({error}). Starting terminal mode instead.")
            terminal_mode()
        except Exception as error:
            # A headless computer cannot open Tkinter windows.
            if type(error).__name__ != "TclError":
                raise
            print(
                f"GUI unavailable ({error}). Starting terminal mode instead.")
            terminal_mode()
