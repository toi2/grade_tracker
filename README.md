# Grade Tracker

A free website that works out your course grades and CGPA for you. Made for BRAC University students. No account needed.

### 👉 [Open the Grade Tracker](https://toi2.github.io/grade_tracker/)

![The tracker on a computer in the dark theme: the three buttons at the top, Coming up, the CGPA planner, degree progress, the CGPA trend chart and a semester’s courses in two columns, one of them open](docs/screenshot.png)

*The courses in the pictures are made up.*

**Jump to:** [Add your past grades](#1-add-your-past-grades) · [Track this semester](#2-track-this-semester) · [Plan your CGPA](#3-plan-your-cgpa) · [Save a backup](#4-save-a-backup) · [Common questions](#common-questions)

## 1. Add your past grades

You only need your grade sheet PDF. There is nothing to type.

1. Sign in to [Connect](https://connect.bracu.ac.bd/student/grade-sheet) and download your grade sheet PDF.
2. Open the [Grade Tracker](https://toi2.github.io/grade_tracker/).
3. Click **Import grades**, then **Import Grade Sheet**, and choose the PDF.
4. Look at the bottom line. Green means the CGPA **matches your sheet**.
5. Click **Add to tracker**. Done!

All your courses are added. If you took a course again, only the latest attempt counts, and the tracker sorts that out for you. To leave a course out, press **Skip** beside it.

**Use the PreConnect app?** Click **Import grades**, then **Import from PreConnect**, and choose its QR picture or paste its code. It only adds to what you have, after showing you a preview. This needs a PreConnect version with the Grade Tracker code, which is not released yet ([more](docs/guide.md#past-semesters)).

**No PDF?** Click **Add New Semester**, then **Add Course**. Type the course name and credits, press **I already know my grade** and enter your grade points, such as `3.7`.

## 2. Track this semester

1. Click **Add New Semester** and name it, such as `Spring 2027`.
2. Click **Add Course**, then type its name and credits.
3. Pick a type, such as **Quizzes** or **Midterm**, and click **Add**. Do this for each quiz, assignment and exam.
4. Fill in the boxes:

| Box | What to type | Example |
|---|---|---|
| **Score** | The marks you got. Leave it empty until you know. | `8` |
| **Out of** | The full marks | `10` |
| **Wt %** | How much it counts towards the course | `5` |

Your course grade and CGPA update as you type. **Total Weight** turns green when everything adds up to 100%.

<img src="docs/screenshot-phone.png" alt="The tracker on a phone: an open course with its components one to a line under the labels Name, Score, Out of and Wt %" width="260">

**Do only your best quizzes count?** Add your quizzes, then set **Count** beside **Quizzes** to, for example, **Best 3**. In the box that appears, type what all the counted quizzes are worth together.

**Something in the wrong group?** Press the group's name, such as **Others**, and pick another. To move or delete one item, press its **⋯** button.

## 3. Plan your CGPA

| I want to know… | Do this |
|---|---|
| What I need in the final to get an A | Open the course, pick a **Target grade** and read the line below it |
| What my CGPA would be with other grades | Click **What-if** and try some. Your real grades do not change |
| What average I need to reach a goal CGPA | Open **CGPA planner** and type your goal and the credits you have left |
| How much of my degree is done | Open **Degree progress** and type the total credits you need |

## 4. Save a backup

Your grades are saved only in the browser you use. **If you clear its data, they are gone**, so keep a copy.

- **Save a copy:** click **Menu**, then **Export Data**.
- **Bring it back, or move to another phone or computer:** click **Import grades**, then **Import Data**, and choose that file. It replaces what is in the tracker there.

## Common questions

**Can anyone see my grades?**
No. Your grades and PDF stay on your device and are never uploaded.

**My CGPA does not match my grade sheet.**
Import the grade sheet again and check that the bottom line is green. If a semester says **Keep mine**, choose **Replace with sheet**. Careful: this replaces any marks you typed in that semester.

**How do I stop a course from counting?**
Open the course and switch off **Count in CGPA**. Switch it on to count it again.

**I deleted something by mistake.**
Press **Undo** in the message that appears. You have 8 seconds.

**Can I use it like an app?**
Yes, and it works without internet once you have opened it. On Android, open the browser menu and tap **Add to Home screen**. On iPhone, open it in Safari, tap **Share**, then **Add to Home Screen**. The iPhone app starts empty, so bring your grades over with a [backup](#4-save-a-backup).

**Can it get the PDF from Connect for me?**
Yes, on a computer, with an [optional add-on](extension/README.md). In Firefox, [install it from Firefox Add-ons](https://addons.mozilla.org/firefox/addon/grade-tracker-sync-for-bracu/). In Chrome or Brave it takes [some setting up](extension/README.md#install), so downloading the PDF yourself is easier for most people.

**Is it official?**
No. It is a student project, not a BRAC University service. Your official grade sheet is always the correct record.

**Something is wrong, or I have an idea.**
Click **Menu**, then **Report a problem**. You need a free GitHub account. Reports are public, so do not include your name, student ID or grades.

## More

- [Full guide](docs/guide.md): every feature, the grading scale and how grades are worked out
- [For developers](docs/developers.md): how to run and change the code
- [Licence](LICENSE): MIT, so anyone may use, copy and change the code for free, as long as they keep the licence notice
