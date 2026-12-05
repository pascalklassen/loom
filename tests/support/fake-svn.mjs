// Stands in for SVN's command-line client in tests, which a test machine may not have. It keeps
// its state in the working copy's `.svn` folder: `fake-status` is what `svn status` prints, each
// command is logged to `fake-log` as one JSON line, `fake-out-of-date` makes a commit fail as out
// of date, and `fake-update-conflicts` is the status an update leaves behind.
import fs from 'node:fs';
import path from 'node:path';

const args = process.argv.slice(2).filter((arg) => arg !== '--non-interactive');
const svn = path.join(process.cwd(), '.svn');
const file = (name) => path.join(svn, name);
const read = (name) => (fs.existsSync(file(name)) ? fs.readFileSync(file(name), 'utf8') : '');
const after = (flag) => (args.includes(flag) ? args[args.indexOf(flag) + 1] : undefined);

const [command] = args;
const logged = { command, args: args.slice(1) };

if (after('--targets')) {
    logged.targets = fs.readFileSync(after('--targets'), 'utf8').split('\n');
}
if (after('--file')) {
    logged.message = fs.readFileSync(after('--file'), 'utf8');
}

if (command !== '--version' && fs.existsSync(svn)) {
    fs.appendFileSync(file('fake-log'), JSON.stringify(logged) + '\n');
}

switch (command) {
    case '--version':
        process.stdout.write('1.14.3\n');
        break;
    case 'status':
        process.stdout.write(read('fake-status'));
        break;
    case 'info':
        process.stdout.write('^/trunk\n');
        break;
    case 'log':
        process.stdout.write(
            [
                '-'.repeat(72),
                'r6 | ana | 2026-12-01 10:00:00 +0100 (Tue, 01 Dec 2026) | 1 line',
                '',
                'ABC-6: earlier work',
                '-'.repeat(72),
                '',
            ].join('\n'),
        );
        break;
    case 'diff':
        for (const target of args.slice(2)) {
            process.stdout.write(`Index: ${target}\n+changed in ${target}\n`);
        }
        break;
    case 'add':
    case 'delete':
        break;
    case 'revert':
        // Brings back a file that went missing, with what the repository last had.
        for (const target of args.slice(args.indexOf('--') + 1)) {
            if (!fs.existsSync(target)) {
                fs.mkdirSync(path.dirname(target), { recursive: true });
                fs.writeFileSync(target, 'as the repository had it\n');
            }
        }
        break;
    case 'move': {
        const [from, to] = args.slice(args.indexOf('--') + 1);
        fs.mkdirSync(path.dirname(to), { recursive: true });
        fs.renameSync(from, to);
        break;
    }
    case 'commit':
        if (fs.existsSync(file('fake-out-of-date'))) {
            process.stderr.write(
                "svn: E155011: Commit failed (details follow):\nsvn: E155011: File 'src/main.c' is out of date\n",
            );
            process.exit(1);
        }
        fs.writeFileSync(file('fake-status'), '');
        process.stdout.write(
            'Sending        src/main.c\nTransmitting file data .done\nCommitting transaction...\nCommitted revision 7.\n',
        );
        break;
    case 'update':
        fs.rmSync(file('fake-out-of-date'), { force: true });
        if (fs.existsSync(file('fake-update-conflicts'))) {
            fs.writeFileSync(file('fake-status'), read('fake-update-conflicts'));
        }
        process.stdout.write("Updating '.':\nAt revision 8.\n");
        break;
    default:
        process.stderr.write(`fake svn doesn't know ${command}\n`);
        process.exit(1);
}
