// The 170 formulas that ten engines were tried with, and Excel's own answers,
// from https://github.com/pascalklassen/loom/issues/36. They were run in Excel
// 16.0 (build 20625); two more that it refuses to take, x18 and h01, never counted.
//
// The data is as it was in the workbook: a sheet with fruit, and the tables
// Tasks, Specs and Odd. In Loom each is a Database, and all their rows link to
// one Page, so `[Fruit].[Qty]` there is what a whole column is in Excel. A
// formula about one row is asked of that row.

/** A day as Excel has it: a number, one too high up to March 1900. */
export const D = (year: number, month: number, day: number) =>
  Date.UTC(year, month - 1, day) / 86_400_000 + 25_569;
/** One of Excel's codes. */
export const E = (code: string) => ({ error: code });
type Answer = number | string | boolean | { error: string } | (number | string)[];

interface Asked {
  id: string;
  excel: string;
  answer: Answer;
}
/** `on` is the row that is asked, or several of them for a list with a value each. */
interface Written extends Asked {
  loom: string;
  on?: string | readonly string[];
}
/** Loom gives something else, or refuses the line with a message that begins like this. */
interface Different extends Written {
  gives: number | string | boolean | null | (number | null)[] | { refused: string };
  why: string;
}
interface NotHeld extends Asked {
  why: string;
}

const tasks = ["T1", "T2", "T3", "T4", "T5"];
const fruit = ["Apple", "apricot", "Banana", "cherry", "Apple 2"];

export const same: Written[] = [
  { id: "b01", excel: "=1+2*3", answer: 7, loom: "1+2*3" },
  { id: "b02", excel: "=-2^2", answer: 4, loom: "-2^2" },
  { id: "b03", excel: "=2^3^2", answer: 64, loom: "2^3^2" },
  { id: "b04", excel: "=10%*200", answer: 20, loom: "10%*200" },
  { id: "b05", excel: '="a"&1&TRUE', answer: "a1TRUE", loom: '"a"&1&TRUE' },
  { id: "b06", excel: '="apple"="APPLE"', answer: true, loom: '"apple"="APPLE"' },
  { id: "b07", excel: '="a"<"B"', answer: true, loom: '"a"<"B"' },
  { id: "b10", excel: '=IF(1>2,"y","n")', answer: "n", loom: 'IF(1>2,"y","n")' },
  { id: "b12", excel: '=IFS(1>2,"a",TRUE,"b")', answer: "b", loom: 'IFS(1>2,"a",TRUE,"b")' },
  { id: "b14", excel: "=ROUND(2.5,0)", answer: 3, loom: "ROUND(2.5,0)" },
  { id: "b15", excel: "=ROUND(-2.5,0)", answer: -3, loom: "ROUND(-2.5,0)" },
  { id: "b16", excel: "=ROUND(1.005,2)", answer: 1.01, loom: "ROUND(1.005,2)" },
  { id: "b17", excel: "=0.1+0.2-0.3", answer: 0, loom: "0.1+0.2-0.3" },
  { id: "b18", excel: "=0.1+0.2=0.3", answer: true, loom: "0.1+0.2=0.3" },
  { id: "b20", excel: '=SWITCH(2,1,"a",2,"b")', answer: "b", loom: 'SWITCH(2,1,"a",2,"b")' },

  { id: "e01", excel: "=SUM(Data!F1:F5)", answer: 4, loom: "SUM([Mixed].[F])" },
  { id: "e02", excel: "=AVERAGE(Data!F1:F5)", answer: 2, loom: "AVERAGE([Mixed].[F])" },
  { id: "e03", excel: "=COUNT(Data!F1:F5)", answer: 2, loom: "COUNT([Mixed].[F])" },
  { id: "e06", excel: '=Data!F2=""', answer: true, loom: '[F]=""', on: "F2" },
  { id: "e09", excel: "=ISBLANK(Data!F2)", answer: true, loom: "ISBLANK([F])", on: "F2" },
  { id: "e12", excel: "=COUNTBLANK(Data!G1:G3)", answer: 3, loom: 'COUNTIF([Blank].[G],"")' },
  { id: "e14", excel: "=AVERAGE(Data!G1)", answer: E("#DIV/0!"), loom: "AVERAGE([F])", on: "F2" },

  { id: "r01", excel: "=1/0", answer: E("#DIV/0!"), loom: "1/0" },
  {
    id: "r07",
    excel: "=SUM(Data!B2:B6,1/0)",
    answer: E("#DIV/0!"),
    loom: "SUM([Fruit].[Qty],1/0)",
  },
  { id: "r12", excel: "=SQRT(-1)", answer: E("#NUM!"), loom: "(-1)^0.5" },

  { id: "d01", excel: "=TODAY()", answer: D(2026, 12, 27), loom: "TODAY()" },
  { id: "d02", excel: "=DATE(2026,12,27)", answer: D(2026, 12, 27), loom: "DATE(2026,12,27)" },
  { id: "d03", excel: "=DATE(2026,14,1)", answer: D(2027, 2, 1), loom: "DATE(2026,14,1)" },
  {
    id: "d16",
    excel: '=TEXT(DATE(2026,12,27),"yyyy-mm-dd")',
    answer: "2026-12-27",
    loom: 'TEXT(DATE(2026,12,27),"yyyy-mm-dd")',
  },
  { id: "h23", excel: '=TEXT(0.256,"0.0%")', answer: "25.6%", loom: 'TEXT(0.256,"0.0%")' },
  {
    id: "h24",
    excel: '=TEXT(DATE(2026,12,27),"dddd, d mmmm")',
    answer: "Sunday, 27 December",
    loom: 'TEXT(DATE(2026,12,27),"dddd, d mmmm")',
  },
  {
    id: "d04",
    excel: "=EDATE(DATE(2028,1,31),1)",
    answer: D(2028, 2, 29),
    loom: "EDATE(DATE(2028,1,31),1)",
  },
  {
    id: "d05",
    excel: "=EOMONTH(DATE(2026,2,10),0)",
    answer: D(2026, 2, 28),
    loom: "EOMONTH(DATE(2026,2,10),0)",
  },
  {
    id: "d09",
    excel: "=WEEKNUM(DATE(2027,1,1),21)",
    answer: 53,
    loom: "ISOWEEKNUM(DATE(2027,1,1))",
  },
  {
    id: "d10",
    excel: "=ISOWEEKNUM(DATE(2027,1,1))",
    answer: 53,
    loom: "ISOWEEKNUM(DATE(2027,1,1))",
  },
  { id: "d14", excel: "=DATE(1900,3,1)", answer: 61, loom: "DATE(1900,3,1)" },
  {
    id: "d17",
    excel: "=WEEKDAY(DATE(2026,12,27),2)",
    answer: 7,
    loom: "WEEKDAY(DATE(2026,12,27),2)",
  },
  { id: "d19", excel: "=Tasks!D2+7", answer: D(2026, 12, 27), loom: "[Due date]+7", on: "T1" },

  {
    id: "l01",
    excel: '=SUMIFS(Data!B2:B6,Data!C2:C6,"Berlin")',
    answer: 15,
    loom: 'SUMIF([Fruit].[City],"Berlin",[Fruit].[Qty])',
  },
  {
    id: "l02",
    excel: '=SUMIFS(Data!B2:B6,Data!C2:C6,"berlin",Data!B2:B6,">5")',
    answer: 10,
    loom: 'SUM(FILTER([Fruit].[Qty],([Fruit].[City]="berlin")*([Fruit].[Qty]>5)))',
  },
  {
    id: "l03",
    excel: '=COUNTIFS(Data!A2:A6,"Ap*")',
    answer: 3,
    loom: 'COUNTIF([Fruit].[Title],"Ap*")',
  },
  {
    id: "l04",
    excel: '=COUNTIFS(Data!A2:A6,"?anana")',
    answer: 1,
    loom: 'COUNTIF([Fruit].[Title],"?anana")',
  },
  {
    id: "l05",
    excel: '=COUNTIFS(Data!D2:D6,"<>")',
    answer: 3,
    loom: 'COUNTIF([Fruit].[Note],"<>")',
  },
  {
    id: "l06",
    excel: '=COUNTIFS(Data!D2:D6,"<>x")',
    answer: 3,
    loom: 'COUNTIF([Fruit].[Note],"<>x")',
  },
  { id: "l07", excel: '=COUNTIFS(Data!D2:D6,"")', answer: 2, loom: 'COUNTIF([Fruit].[Note],"")' },
  {
    id: "l08",
    excel: '=COUNTIFS(Data!A2:A6,"<>Apple",Data!C2:C6,"Paris")',
    answer: 1,
    loom: 'SUM(([Fruit].[Title]<>"Apple")*([Fruit].[City]="Paris"))',
  },
  {
    id: "l13",
    excel: '=SUMPRODUCT((Data!C2:C6="Berlin")*Data!B2:B6)',
    answer: 15,
    loom: 'SUM(([Fruit].[City]="Berlin")*[Fruit].[Qty])',
  },
  {
    id: "l14",
    excel: '=SUMPRODUCT(--(Data!A2:A6="apple"),Data!B2:B6)',
    answer: 17,
    loom: 'SUM(--([Fruit].[Title]="apple")*[Fruit].[Qty])',
  },
  {
    id: "l16",
    excel: '=AVERAGEIFS(Data!B2:B6,Data!C2:C6,"Paris")',
    answer: 13.5,
    loom: 'AVERAGE(FILTER([Fruit].[Qty],[Fruit].[City]="Paris"))',
  },
  {
    id: "l17",
    excel: '=MAXIFS(Data!B2:B6,Data!C2:C6,"Berlin")',
    answer: 10,
    loom: 'MAX(FILTER([Fruit].[Qty],[Fruit].[City]="Berlin"))',
  },

  // One value in a row: a list of several is read as one text.
  {
    id: "m01",
    excel: '=FILTER(Data!A2:A6,Data!C2:C6="Paris")',
    answer: "apricot, Apple",
    loom: 'TEXTJOIN(", ",TRUE,FILTER([Fruit].[Title],[Fruit].[City]="Paris"))',
  },
  {
    id: "m03",
    excel: '=FILTER(Data!A2:A6,Data!C2:C6="Oslo","none")',
    answer: "none",
    loom: 'TEXTJOIN(", ",TRUE,FILTER([Fruit].[Title],[Fruit].[City]="Oslo","none"))',
  },
  {
    id: "m07",
    excel: '=SUM(FILTER(Data!B2:B6,Data!C2:C6="Paris"))',
    answer: 27,
    loom: 'SUM(FILTER([Fruit].[Qty],[Fruit].[City]="Paris"))',
  },
  {
    id: "m10",
    excel: "=MAP(Data!B2:B6,LAMBDA(v,v*2))",
    answer: [20, 40, 10, 16, 14],
    loom: "[Qty]*2",
    on: fruit,
  },
  {
    id: "m11",
    excel: "=REDUCE(0,Data!B2:B6,LAMBDA(a,v,a+v))",
    answer: 50,
    loom: "SUM([Fruit].[Qty])",
  },
  {
    id: "m12",
    excel: '=TEXTJOIN(", ",TRUE,Data!D2:D6)',
    answer: "x, y, x",
    loom: 'TEXTJOIN(", ",TRUE,[Fruit].[Note])',
  },
  { id: "m14", excel: "=Data!B2:B6*2", answer: [20, 40, 10, 16, 14], loom: "[Qty]*2", on: fruit },
  {
    id: "m18",
    excel: "=BYROW(Data!B2:B4,LAMBDA(r,SUM(r)))",
    answer: [10, 20, 5],
    loom: "SUM([Qty])",
    on: fruit.slice(0, 3),
  },

  {
    id: "t01",
    excel: '=COUNTIFS(Tasks[Status],"Done")',
    answer: 3,
    loom: 'COUNTIF([Tasks].[Status],"Done")',
  },
  { id: "t02", excel: "=[@Price]*[@Amount]", answer: 20, loom: "[Price]*[Amount]", on: "T1" },
  { id: "t04", excel: "=[@[Due date]]", answer: D(2026, 12, 20), loom: "[Due date]", on: "T1" },
  {
    id: "t05",
    excel: '=COUNTIFS(Tasks[Spec],[@Name],Tasks[Status],"Done")',
    answer: 2,
    loom: 'COUNTIF([Tasks].[Status],"Done")',
    on: "Alpha",
  },
  {
    id: "t06",
    excel: '=COUNTIFS(Tasks[Spec],[@Name],Tasks[Status],"Done")',
    answer: 0,
    loom: 'COUNTIF([Tasks].[Status],"Done")',
    on: "Gamma",
  },
  { id: "t07", excel: "=Tasks[@Price]*2", answer: 20, loom: "[Price]*2", on: "T1" },
  { id: "t08", excel: "=Tasks[[#This Row],[Price]]*2", answer: 20, loom: "[Price]*2", on: "T1" },
  {
    id: "t09",
    excel: "=SUM(Tasks[[Price]:[Amount]])",
    answer: 37,
    loom: "SUM([Tasks].[Price],[Tasks].[Amount])",
  },
  {
    id: "t11",
    excel: "=SUM(Tasks[Cost '[EUR']])",
    answer: 13,
    loom: "SUM([Tasks].[Cost '[EUR']])",
  },
  {
    id: "t12",
    excel: '=FILTER(Tasks[Name],Tasks[Spec]="Alpha")',
    answer: "T1, T2, T4",
    loom: 'TEXTJOIN(", ",TRUE,FILTER([Tasks].[Title],[Tasks].[Spec].[Title]="Alpha"))',
  },
  {
    id: "t13",
    excel: "=XLOOKUP([@Spec],Specs[Name],Specs[Priority])",
    answer: "High",
    loom: "[Spec].[Priority]",
    on: "T1",
  },
  { id: "t14", excel: "=ROWS(Tasks)", answer: 5, loom: "COUNTA([Tasks])" },
  {
    id: "t16",
    excel: "=SUMPRODUCT((Tasks[Spec]=[@Name])*Tasks[Price]*Tasks[Amount])",
    answer: 42,
    loom: "SUM([Tasks].[Price]*[Tasks].[Amount])",
    on: "Alpha",
  },
  {
    id: "t17",
    excel: '=COUNTIFS(Tasks[Spec],[@Name],Tasks[Due date],"<"&DATE(2026,12,29))',
    answer: 2,
    loom: 'COUNTIF([Tasks].[Due date],"<"&DATE(2026,12,29))',
    on: "Alpha",
  },
  {
    id: "t18",
    excel:
      '=TEXTJOIN(", ",TRUE,FILTER(Tasks[Name],(Tasks[Spec]=[@Name])*(Tasks[Status]="Open"),""))',
    answer: "T2",
    loom: 'TEXTJOIN(", ",TRUE,FILTER([Tasks].[Title],[Tasks].[Status]="Open",""))',
    on: "Alpha",
  },

  { id: "x01", excel: "=ROWS(Tasks[])", answer: 5, loom: "COUNTA([Tasks])" },
  { id: "x02", excel: "=ROWS(Tasks[#Data])", answer: 5, loom: "COUNTA([Tasks])" },
  { id: "x04", excel: "=SUM(tasks[price])", answer: 26, loom: "SUM([tasks].[price])" },
  { id: "x05", excel: "=[@[Cost '[EUR']]]", answer: 1.5, loom: "[Cost '[EUR']]", on: "T1" },
  {
    id: "x06",
    excel: "=Tasks[[#This Row],[Cost '[EUR']]]",
    answer: 1.5,
    loom: "[Cost '[EUR']]",
    on: "T1",
  },
  {
    id: "x07",
    excel: '=COUNTIFS(Tasks[Spec],Specs[[#This Row],[Name]],Tasks[Status],"Done")',
    answer: 2,
    loom: 'COUNTIF([Tasks].[Status],"Done")',
    on: "Alpha",
  },
  {
    id: "x08",
    excel: '=COUNTIFS(Tasks[Spec],A2,Tasks[Status],"Done")',
    answer: 2,
    loom: 'COUNTIF([Tasks].[Status],"Done")',
    on: "Alpha",
  },
  {
    id: "x09",
    excel: "=SUM(Tasks[Price]*Tasks[Amount])",
    answer: 49,
    loom: "SUM([Tasks].[Price]*[Tasks].[Amount])",
  },
  { id: "x10", excel: "=Tasks[Price]", answer: [10, 4, 7, 2, 3], loom: "[Price]", on: tasks },
  {
    id: "x11",
    excel: "=Tasks[[#This Row],[Due date]]",
    answer: D(2026, 12, 20),
    loom: "[Due date]",
    on: "T1",
  },
  { id: "x12", excel: "=SUM(Odd[Owner''s '#1])", answer: 11, loom: "SUM([Odd].[Owner''s '#1])" },
  { id: "x13", excel: "=SUM(Odd[Größe (cm)])", answer: 22, loom: "SUM([Odd].[Größe (cm)])" },
  { id: "x14", excel: "=SUM(Odd[A,B])", answer: 33, loom: "SUM([Odd].[A,B])" },
  { id: "x15", excel: "=SUM(Odd[x:y])", answer: 44, loom: "SUM([Odd].[x:y])" },
  { id: "x16", excel: "=[@[Größe (cm)]]*2", answer: 4, loom: "[Größe (cm)]*2", on: "O1" },
  {
    id: "x17",
    excel: '=IF([@Status]="Done",[@Price],0)',
    answer: 10,
    loom: 'IF([Status]="Done",[Price],0)',
    on: "T1",
  },

  {
    id: "h02",
    excel: '=SUM(--(FILTER(Tasks[Status],Tasks[Spec]="Alpha")="Done"))',
    answer: 2,
    loom: 'SUM(--(FILTER([Tasks].[Status],[Tasks].[Spec].[Title]="Alpha")="Done"))',
  },
  {
    id: "h17",
    excel: '=COUNTIFS(Tasks[Due date],">=2026-12-20",Tasks[Due date],"<2026-12-29")',
    answer: 2,
    loom: 'COUNTIF([Tasks].[Due date],">=2026-12-20")-COUNTIF([Tasks].[Due date],">=2026-12-29")',
  },
  {
    id: "h21",
    excel: "=BYROW(Tasks[[Price]:[Amount]],SUM)",
    answer: [12, 7, 8, 7, 3],
    loom: "SUM([Price],[Amount])",
    on: tasks,
  },
  { id: "h25", excel: '="Straße"="STRASSE"', answer: true, loom: '"Straße"="STRASSE"' },
  {
    id: "h27",
    excel: "=SUMPRODUCT((MONTH(Tasks[Due date])=12)*Tasks[Price])",
    answer: 23,
    loom: "SUM((MONTH([Tasks].[Due date])=12)*[Tasks].[Price])",
  },
  {
    id: "h30",
    excel: '=IF(Data!B2:B4>7,"big","small")',
    answer: ["big", "big", "small"],
    loom: 'IF([Qty]>7,"big","small")',
    on: fruit.slice(0, 3),
  },
];

const oneKind = "A Formula knows its kinds before it runs, and says so instead of guessing.";
const noZero = "An empty value is empty, not 0 (issue 29).";
const saidBefore = "What can't work is refused while it is written, not shown as a code later.";
export const different: Different[] = [
  {
    id: "b13",
    excel: '=IFERROR(1/0,"bad")',
    answer: "bad",
    loom: 'IFERROR(1/0,"bad")',
    gives: { refused: "This can give a number, and here text." },
    why: "A Formula gives one kind (issue 29), so a number can't become a word.",
  },
  {
    id: "b08",
    excel: '=1<"a"',
    answer: true,
    loom: '1<"a"',
    gives: { refused: "This compares a number with text." },
    why: oneKind,
  },
  {
    id: "b09",
    excel: "=1=TRUE",
    answer: false,
    loom: "1=TRUE",
    gives: { refused: "This compares a number with yes or no." },
    why: oneKind,
  },
  {
    id: "b11",
    excel: '=IF(1>2,"y")',
    answer: false,
    loom: 'IF(1>2,"y")',
    gives: null,
    why: "IF without an else is empty (issue 29). FALSE would be a second kind.",
  },
  {
    id: "b19",
    excel: '="5"+1',
    answer: 6,
    loom: '"5"+1',
    gives: { refused: "“+” needs a number, and this is text." },
    why: oneKind,
  },
  {
    id: "e04",
    excel: "=COUNTA(Data!F1:F5)",
    answer: 4,
    loom: "COUNTA([Mixed].[F])",
    gives: 2,
    why: "A Number Property holds numbers only: the text 4 and the TRUE of the sheet aren't in it.",
  },
  { id: "e05", excel: "=Data!F2*5", answer: 0, loom: "[F]*5", on: "F2", gives: null, why: noZero },
  {
    id: "e07",
    excel: "=Data!F2=0",
    answer: true,
    loom: "[F]=0",
    on: "F2",
    gives: false,
    why: noZero,
  },
  { id: "e08", excel: "=Data!F2", answer: 0, loom: "[F]", on: "F2", gives: null, why: noZero },
  {
    id: "e10",
    excel: "=ISBLANK(Data!G2)",
    answer: false,
    loom: "ISBLANK([G])",
    on: "G2",
    gives: true,
    why: "A text without letters is what an empty Text is, so it is empty too.",
  },
  {
    id: "e11",
    excel: "=COUNTA(Data!G1:G3)",
    answer: 1,
    loom: "COUNTA([Blank].[G])",
    gives: 0,
    why: "A text without letters is empty.",
  },
  {
    id: "e13",
    excel: "=Data!G2*1",
    answer: E("#VALUE!"),
    loom: '""*1',
    gives: null,
    why: "A text without letters is empty, and so is what is made of it.",
  },
  {
    id: "e15",
    excel: '=SUM("3",TRUE)',
    answer: 4,
    loom: 'SUM("3",TRUE)',
    gives: { refused: "SUM needs a number, and this is text." },
    why: oneKind,
  },
  {
    id: "r02",
    excel: '="a"*1',
    answer: E("#VALUE!"),
    loom: '"a"*1',
    gives: { refused: "“*” needs a number, and this is text." },
    why: saidBefore,
  },
  {
    id: "r03",
    excel: "=NOSUCHFN(1)",
    answer: E("#NAME?"),
    loom: "NOSUCHFN(1)",
    gives: { refused: "Loom has no function called NOSUCHFN." },
    why: saidBefore,
  },
  {
    id: "r04",
    excel: "=nosuchname+1",
    answer: E("#NAME?"),
    loom: "[nosuchname]+1",
    gives: { refused: "There is no Property called nosuchname." },
    why: saidBefore,
  },
  {
    id: "r05",
    excel: "=#REF!+1",
    answer: E("#REF!"),
    loom: "[#REF!]+1",
    gives: { refused: "There is no Property called #REF!." },
    why: saidBefore,
  },
  {
    id: "d13",
    excel: "=DATE(1900,2,29)",
    answer: 60,
    loom: "DATE(1900,2,29)",
    gives: "1900-03-01",
    why: "There was no such day. Excel keeps it for the sake of Lotus 1-2-3.",
  },
  {
    id: "d18",
    excel: '=YEAR("2026-12-27")',
    answer: 2026,
    loom: 'YEAR("2026-12-27")',
    gives: { refused: "YEAR needs a date, and this is text." },
    why: oneKind,
  },
  {
    id: "m02",
    excel: '=FILTER(Data!A2:A6,Data!C2:C6="Oslo")',
    answer: E("#CALC!"),
    loom: 'COUNTA(FILTER([Fruit].[Title],[Fruit].[City]="Oslo"))',
    gives: 0,
    why: "A list can have nothing in it, and SUM of nothing is 0 (issue 29).",
  },
  {
    id: "t03",
    excel: "=[@Price]*[@Amount]",
    answer: 0,
    loom: "[Price]*[Amount]",
    on: "T5",
    gives: null,
    why: noZero,
  },
  {
    id: "h18",
    excel: '="10"+"5"',
    answer: 15,
    loom: '"10"+"5"',
    gives: { refused: "“+” needs a number, and this is text." },
    why: oneKind,
  },
  {
    id: "h19",
    excel: "=SUM(Data!A:A,Data!B:B)",
    answer: 50,
    loom: "SUM([Fruit].[Title],[Fruit].[Qty])",
    gives: { refused: "SUM needs a number, and Title holds several texts." },
    why: oneKind,
  },
  {
    id: "h20",
    excel: "=MAP(Tasks[Price],Tasks[Amount],LAMBDA(p,a,p*a))",
    answer: [20, 12, 7, 10, 0],
    loom: "[Price]*[Amount]",
    on: tasks,
    gives: [20, 12, 7, 10, null],
    why: noZero,
  },
];

const noPlaces =
  "Rows have no numbered places and no addresses, since sorting would change what is meant.";
const byLink =
  "Looking something up by its name is what a link is for, and that knows two of the same name apart.";
const later = "The function isn't one of the first (issue 29); others follow when they are needed.";
const manyCells = "It fills several cells, and a Property has one value in each row.";
const ownFunctions = "There are no names of one's own for values and functions in a line.";
const noHeader = "A Database has no row of headers to count or read.";
export const notHeld: NotHeld[] = [
  { id: "r06", excel: "=NA()", answer: E("#N/A"), why: later },
  { id: "r08", excel: "=1+NA()", answer: E("#N/A"), why: later },
  { id: "r09", excel: "=ISERROR(1/0)", answer: true, why: later },
  { id: "r10", excel: '=IFNA(NA(),"x")', answer: "x", why: later },
  { id: "r11", excel: '=IFNA(1/0,"x")', answer: E("#DIV/0!"), why: later },
  { id: "r13", excel: "=INDEX(Data!A1:B2,5,1)", answer: E("#REF!"), why: noPlaces },
  { id: "r14", excel: '=VLOOKUP("zzz",Data!A2:B6,2,FALSE)', answer: E("#N/A"), why: byLink },
  { id: "d06", excel: '=DATEDIF(DATE(2024,2,29),DATE(2026,12,27),"y")', answer: 2, why: later },
  { id: "d07", excel: '=DATEDIF(DATE(2024,2,29),DATE(2026,12,27),"m")', answer: 33, why: later },
  { id: "d08", excel: "=WEEKNUM(DATE(2027,1,1))", answer: 1, why: later },
  { id: "d11", excel: "=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,31))", answer: 9, why: later },
  {
    id: "d12",
    excel: "=NETWORKDAYS(DATE(2026,12,21),DATE(2026,12,31),DATE(2026,12,25))",
    answer: 8,
    why: later,
  },
  {
    id: "d15",
    excel: '=TEXT(60,"yyyy-mm-dd")',
    answer: "1900-02-29",
    why: "A date is no number, and this day never was.",
  },
  { id: "l09", excel: '=XLOOKUP("banana",Data!A2:A6,Data!B2:B6)', answer: 5, why: byLink },
  { id: "l10", excel: '=XLOOKUP("zzz",Data!A2:A6,Data!B2:B6,"none")', answer: "none", why: byLink },
  { id: "l11", excel: '=XLOOKUP("Apple",Data!A2:A6,Data!B2:B6,,0,-1)', answer: 7, why: byLink },
  { id: "l12", excel: '=INDEX(Data!B2:B6,MATCH("cherry",Data!A2:A6,0))', answer: 8, why: noPlaces },
  { id: "l15", excel: "=MATCH(8,{5,7,9},1)", answer: 2, why: noPlaces },
  { id: "m04", excel: "=SORT(Data!B2:B6)", answer: [5, 7, 8, 10, 20], why: manyCells },
  { id: "m05", excel: "=SORT(Data!B2:B6,1,-1)", answer: [20, 10, 8, 7, 5], why: manyCells },
  { id: "m06", excel: "=UNIQUE(Data!C2:C6)", answer: ["Berlin", "Paris", "Rome"], why: manyCells },
  { id: "m08", excel: "=LET(x,5,y,x*2,x+y)", answer: 15, why: ownFunctions },
  { id: "m09", excel: "=LAMBDA(x,x*2)(4)", answer: 8, why: ownFunctions },
  { id: "m13", excel: '=TEXTSPLIT("a,b,c",",")', answer: ["a", "b", "c"], why: manyCells },
  { id: "m15", excel: "=SUM(F!A1#)", answer: 50, why: noPlaces },
  { id: "m16", excel: "=SORT(Data!B2:B6)", answer: E("#SPILL!"), why: manyCells },
  { id: "m17", excel: "=SEQUENCE(2,3)", answer: [1, 2, 3, 4, 5, 6], why: manyCells },
  { id: "t10", excel: "=Tasks[[#Headers],[Price]]", answer: "Price", why: noHeader },
  { id: "t15", excel: "=ROWS(Tasks[#All])", answer: 6, why: noHeader },
  { id: "n01", excel: "=100*TaxRate", answer: 19, why: ownFunctions },
  { id: "n02", excel: "=SUM(Qtys)", answer: 50, why: ownFunctions },
  { id: "n03", excel: "=TWICE(4)", answer: 8, why: ownFunctions },
  { id: "x03", excel: "=COUNTA(Tasks[[#All],[Price]])", answer: 6, why: noHeader },
  {
    id: "h03",
    excel: "=GROUPBY(Data!C2:C6,Data!B2:B6,SUM,0,0)",
    answer: ["Berlin", 15, "Paris", 27, "Rome", 8],
    why: manyCells,
  },
  { id: "h04", excel: '=REGEXTEST("Task-12","^[A-Z][a-z]+-[0-9]+$")', answer: true, why: later },
  { id: "h05", excel: '=TEXTAFTER("a/b/c","/",-1)', answer: "c", why: later },
  {
    id: "h06",
    excel: "=LET(f,LAMBDA(s,n,IF(n<2,1,n*s(s,n-1))),f(f,5))",
    answer: 120,
    why: ownFunctions,
  },
  {
    id: "h07",
    excel: '=VSTACK(Data!A2:A3,"end")',
    answer: ["Apple", "apricot", "end"],
    why: manyCells,
  },
  { id: "h08", excel: "=SUM(TAKE(SORT(Data!B2:B6,,-1),2))", answer: 30, why: noPlaces },
  { id: "h09", excel: "=SUM(CHOOSECOLS(Tasks[[Price]:[Amount]],2))", answer: 11, why: noPlaces },
  { id: "h10", excel: '=XMATCH("ch*",Data!A2:A6,2)', answer: 4, why: noPlaces },
  { id: "h11", excel: '=INDIRECT("Data!B"&3)', answer: 20, why: noPlaces },
  { id: "h12", excel: "=SUM(OFFSET(Data!B2,1,0,2,1))", answer: 25, why: noPlaces },
  {
    id: "h13",
    excel: "=SUBTOTAL(9,Data!B2:B6)",
    answer: 50,
    why: "It skips the rows a filter hides, and what a Formula gives doesn't hang on a View.",
  },
  { id: "h14", excel: "=AGGREGATE(14,6,Data!B2:B6,2)", answer: 10, why: later },
  { id: "h15", excel: "=YEARFRAC(DATE(2026,1,1),DATE(2026,7,1),1)", answer: 181 / 365, why: later },
  { id: "h16", excel: "=WORKDAY.INTL(DATE(2026,12,24),1,7)", answer: D(2026, 12, 27), why: later },
  {
    id: "h22",
    excel: '=ROUND(-1.5,0)&"|"&INT(-1.5)&"|"&TRUNC(-1.5)&"|"&MOD(-7,3)',
    answer: "-2|-2|-1|2",
    why: later,
  },
  { id: "h26", excel: '=SEARCH("b?r","xxBerlin")', answer: 3, why: later },
  {
    id: "h28",
    excel: '=TEXTJOIN(",",TRUE,SORTBY(Tasks[Name],Tasks[Due date],1))',
    answer: "T3,T1,T4,T2,T5",
    why: later,
  },
  { id: "h29", excel: "=SCAN(0,Data!B2:B4,LAMBDA(a,v,a+v))", answer: [10, 30, 35], why: noPlaces },
];
