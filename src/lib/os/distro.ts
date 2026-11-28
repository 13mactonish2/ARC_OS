// REDSEC — Term X "distro" training mode.
// Simulates the terminal command surface of real Linux distributions and the
// BSD family INSIDE Term X — package managers (apt/pacman/dnf/yum/zypper/apk/
// emerge/pkg/pkg_add/pkgin), systemd/service, journalctl, ufw/firewalld, nmap
// and the usual coreutils identities — so the OS can be used as a safe
// TRAINING environment for learning Linux/BSD terminal codes.
//
//   · This is a simulator: REDSEC is a native OS, not Linux or BSD. Nothing is
//     actually installed, scanned or broken — every output line is generated.
//   · Only the terminal surface is emulated (no desktop environment is claimed).
//   · REDSEC commands keep working; `distro off` returns to the native shell.
'use client'

export interface DistroSpec {
  id: string
  name: string
  family: 'linux' | 'bsd'
  kernelTag: string
  pm: 'apt' | 'pacman' | 'dnf' | 'yum' | 'zypper' | 'apk' | 'emerge' | 'pkg' | 'pkg_add' | 'pkgin'
  pmLabel: string
  host: string
  user: string
  suite: string
  osRelease: string[]
  tools?: string[]
  accent: string
}

export const DISTROS: DistroSpec[] = [
  {
    id: 'kali', name: 'Kali Linux', family: 'linux', kernelTag: '6.6.13-kali1-amd64',
    pm: 'apt', pmLabel: 'apt (Debian family)', host: 'kali', user: 'kali', suite: 'kali-rolling',
    osRelease: ['PRETTY_NAME="Kali GNU/Linux Rolling"', 'NAME="Kali GNU/Linux"', 'VERSION="2024.1"', 'ID=kali', 'ID_LIKE=debian', 'HOME_URL="https://www.kali.org/"'],
    tools: ['nmap', 'metasploit (msfconsole)', 'wireshark', 'burpsuite', 'john the ripper', 'hashcat', 'hydra', 'nikto', 'gobuster', 'sqlmap', 'aircrack-ng', 'netcat'],
    accent: '#367bf0',
  },
  {
    id: 'debian', name: 'Debian GNU/Linux', family: 'linux', kernelTag: '6.1.0-18-amd64',
    pm: 'apt', pmLabel: 'apt / apt-get (dpkg)', host: 'debian', user: 'user', suite: 'bookworm',
    osRelease: ['PRETTY_NAME="Debian GNU/Linux 12 (bookworm)"', 'NAME="Debian GNU/Linux"', 'VERSION_ID="12"', 'VERSION="12 (bookworm)"', 'ID=debian', 'HOME_URL="https://www.debian.org/"'],
    accent: '#d70a53',
  },
  {
    id: 'ubuntu', name: 'Ubuntu', family: 'linux', kernelTag: '6.5.0-28-generic',
    pm: 'apt', pmLabel: 'apt (snap-adjacent)', host: 'ubuntu', user: 'ubuntu', suite: 'noble',
    osRelease: ['PRETTY_NAME="Ubuntu 24.04 LTS"', 'NAME="Ubuntu"', 'VERSION_ID="24.04"', 'VERSION="24.04 LTS (Noble Numbat)"', 'ID=ubuntu', 'HOME_URL="https://www.ubuntu.com/"'],
    accent: '#e95420',
  },
  {
    id: 'mint', name: 'Linux Mint', family: 'linux', kernelTag: '5.15.0-97-generic',
    pm: 'apt', pmLabel: 'apt', host: 'mint', user: 'mint', suite: 'virginia',
    osRelease: ['PRETTY_NAME="Linux Mint 21.3"', 'NAME="Linux Mint"', 'VERSION_ID="21.3"', 'ID=linuxmint', 'ID_LIKE="debian ubuntu"'],
    accent: '#87cf3e',
  },
  {
    id: 'parrot', name: 'Parrot Security', family: 'linux', kernelTag: '6.5.0-parrot1-amd64',
    pm: 'apt', pmLabel: 'apt (Debian family)', host: 'parrot', user: 'user', suite: 'lts',
    osRelease: ['PRETTY_NAME="Parrot Security 6.0 (siglo XXI)"', 'NAME="Parrot OS"', 'ID=parrot', 'ID_LIKE=debian', 'HOME_URL="https://www.parrotsec.org/"'],
    tools: ['nmap', 'metasploit (msfconsole)', 'burpsuite', 'john', 'hashcat', 'hydra', 'nikto', 'wifite'],
    accent: '#26c6da',
  },
  {
    id: 'arch', name: 'Arch Linux', family: 'linux', kernelTag: '6.7.9-arch1-1',
    pm: 'pacman', pmLabel: 'pacman (+ AUR helpers)', host: 'archbox', user: 'arch', suite: 'rolling',
    osRelease: ['PRETTY_NAME="Arch Linux"', 'NAME="Arch Linux"', 'ID=arch', 'BUILD_ID=rolling', 'HOME_URL="https://archlinux.org/"'],
    accent: '#1793d1',
  },
  {
    id: 'manjaro', name: 'Manjaro Linux', family: 'linux', kernelTag: '6.6.16-1-MANJARO',
    pm: 'pacman', pmLabel: 'pacman / pamac', host: 'manjaro', user: 'mhwd', suite: 'stable',
    osRelease: ['PRETTY_NAME="Manjaro Linux"', 'NAME="Manjaro Linux"', 'ID=manjaro', 'ID_LIKE=arch'],
    accent: '#35bf5c',
  },
  {
    id: 'fedora', name: 'Fedora Linux', family: 'linux', kernelTag: '6.7.9-200.fc39.x86_64',
    pm: 'dnf', pmLabel: 'dnf (rpm)', host: 'fedora', user: 'fedora', suite: 'f39',
    osRelease: ['PRETTY_NAME="Fedora Linux 39 (Workstation Edition)"', 'NAME="Fedora Linux"', 'VERSION_ID="39"', 'ID=fedora', 'HOME_URL="https://fedoraproject.org/"'],
    accent: '#51a2da',
  },
  {
    id: 'redhat', name: 'Red Hat Enterprise Linux', family: 'linux', kernelTag: '4.18.0-513.el8.x86_64',
    pm: 'yum', pmLabel: 'yum / dnf (rpm)', host: 'rhel', user: 'admin', suite: 'el8',
    osRelease: ['NAME="Red Hat Enterprise Linux"', 'VERSION="8.9 (Ootpa)"', 'ID=rhel', 'VERSION_ID="8.9"', 'HOME_URL="https://www.redhat.com/"'],
    accent: '#ee0000',
  },
  {
    id: 'centos', name: 'CentOS Stream', family: 'linux', kernelTag: '5.14.0-364.el9.x86_64',
    pm: 'dnf', pmLabel: 'dnf / yum (rpm)', host: 'centos', user: 'admin', suite: 'el9',
    osRelease: ['NAME="CentOS Stream"', 'VERSION="9"', 'ID="centos"', 'ID_LIKE="rhel fedora"'],
    accent: '#9ccd86',
  },
  {
    id: 'rocky', name: 'Rocky Linux', family: 'linux', kernelTag: '5.14.0-364.19.1.el9_3.x86_64',
    pm: 'dnf', pmLabel: 'dnf (rpm)', host: 'rocky', user: 'admin', suite: 'el9',
    osRelease: ['NAME="Rocky Linux"', 'VERSION="9.3 (Blue Onyx)"', 'ID="rocky"', 'ID_LIKE="rhel centos fedora"'],
    accent: '#10b981',
  },
  {
    id: 'opensuse', name: 'openSUSE Leap', family: 'linux', kernelTag: '5.14.21-150500.55-default',
    pm: 'zypper', pmLabel: 'zypper (rpm)', host: 'linux', user: 'tux', suite: 'leap15.5',
    osRelease: ['NAME="openSUSE Leap"', 'VERSION="15.5"', 'ID="opensuse-leap"', 'HOME_URL="https://www.opensuse.org/"'],
    accent: '#73ba25',
  },
  {
    id: 'tumbleweed', name: 'openSUSE Tumbleweed', family: 'linux', kernelTag: '6.7.9-1-default',
    pm: 'zypper', pmLabel: 'zypper (rpm)', host: 'linux', user: 'tux', suite: 'tumbleweed',
    osRelease: ['NAME="openSUSE Tumbleweed"', 'ID="opensuse-tumbleweed"', 'ID_LIKE="opensuse suse"'],
    accent: '#73ba25',
  },
  {
    id: 'alpine', name: 'Alpine Linux', family: 'linux', kernelTag: '6.6.13-0-lts',
    pm: 'apk', pmLabel: 'apk', host: 'alpine', user: 'alpine', suite: 'v3.19',
    osRelease: ['NAME="Alpine Linux"', 'ID=alpine', 'VERSION_ID=3.19.3', 'HOME_URL="https://alpinelinux.org/"'],
    accent: '#0d597f',
  },
  {
    id: 'gentoo', name: 'Gentoo Linux', family: 'linux', kernelTag: '6.6.13-gentoo',
    pm: 'emerge', pmLabel: 'emerge (portage)', host: 'gentoo', user: 'gentoo', suite: 'rolling',
    osRelease: ['NAME="Gentoo Linux"', 'ID=gentoo', 'HOME_URL="https://www.gentoo.org/"'],
    accent: '#54487a',
  },
  {
    id: 'freebsd', name: 'FreeBSD', family: 'bsd', kernelTag: 'FreeBSD 14.0-RELEASE',
    pm: 'pkg', pmLabel: 'pkg', host: 'freebsd', user: 'root', suite: 'release/14.0',
    osRelease: ['NAME="FreeBSD"', 'VERSION="14.0-RELEASE"', 'ID=freebsd', 'HOME_URL="https://www.freebsd.org/"'],
    accent: '#ab2b28',
  },
  {
    id: 'ghostbsd', name: 'GhostBSD', family: 'bsd', kernelTag: 'FreeBSD 14.0-STABLE',
    pm: 'pkg', pmLabel: 'pkg', host: 'ghostbsd', user: 'ghost', suite: 'release/14.0',
    osRelease: ['NAME="GhostBSD"', 'VERSION="24.01"', 'ID=ghostbsd', 'ID_LIKE=freebsd'],
    accent: '#1d6fa5',
  },
  {
    id: 'openbsd', name: 'OpenBSD', family: 'bsd', kernelTag: 'OpenBSD 7.5 (GENERIC.MP)',
    pm: 'pkg_add', pmLabel: 'pkg_add', host: 'openbsd', user: 'user', suite: '7.5-stable',
    osRelease: ['NAME="OpenBSD"', 'VERSION="7.5"', 'ID=openbsd', 'HOME_URL="https://www.openbsd.org/"'],
    accent: '#f2ca30',
  },
  {
    id: 'netbsd', name: 'NetBSD', family: 'bsd', kernelTag: 'NetBSD 10.0 (GENERIC)',
    pm: 'pkgin', pmLabel: 'pkgin', host: 'netbsd', user: 'user', suite: '10.0',
    osRelease: ['NAME="NetBSD"', 'VERSION="10.0"', 'ID=netbsd', 'HOME_URL="https://www.netbsd.org/"'],
    accent: '#ee7b3a',
  },
  {
    id: 'dragonflybsd', name: 'DragonFly BSD', family: 'bsd', kernelTag: 'DragonFly v6.4.0RELEASE',
    pm: 'pkg', pmLabel: 'pkg (dports)', host: 'dragonfly', user: 'user', suite: 'v6.4.0',
    osRelease: ['NAME="DragonFly BSD"', 'VERSION="6.4.0"', 'ID=dragonfly'],
    accent: '#b3502d',
  },
]

export function findDistro(id: string): DistroSpec | undefined {
  const k = id.trim().toLowerCase()
  if (!k) return undefined
  return DISTROS.find((d) => d.id === k)
}

export interface DistroLine { t: string; k?: 'out' | 'ok' | 'dim' | 'err' | 'head' }

const L = (t: string, k: DistroLine['k'] = 'out'): DistroLine => ({ t, k })

function pickPkg(args: string[]): string {
  const tokens = args.filter((a) => !/^-/.test(a))
  return tokens[0] || 'hello-world'
}

function fakeVer(pkg: string): string {
  let h = 0
  for (let i = 0; i < pkg.length; i++) h = (h * 31 + pkg.charCodeAt(i)) >>> 0
  const maj = 1 + (h % 6)
  const min = h % 20
  const pat = h % 12
  return `${maj}.${min}.${pat}`
}

function fakeSize(pkg: string): string {
  let h = 0
  for (let i = 0; i < pkg.length; i++) h = (h * 17 + pkg.charCodeAt(i)) >>> 0
  return `${1 + (h % 40)}.${h % 10} MB`
}

function repoUrl(d: DistroSpec): string {
  switch (d.pm) {
    case 'apt': return d.id === 'kali' ? 'http://http.kali.org/kali' : d.id === 'parrot' ? 'https://deb.parrot.sh/parrot' : 'http://deb.debian.org/debian'
    case 'pacman': return 'https://geo.mirror.pkgbuild.com/core/os/x86_64'
    case 'dnf':
    case 'yum': return 'https://mirrors.fedoraproject.org/mirrorlist'
    case 'zypper': return 'https://cdn.opensuse.org/distribution/leap/15.5/repo/oss'
    case 'apk': return 'https://dl-cdn.alpinelinux.org/alpine/v3.19/main'
    case 'emerge': return 'rsync://rsync.gentoo.org/gentoo-portage'
    case 'pkg': return d.id === 'dragonflybsd' ? 'https://mirror-master.dragonflybsd.org/dports' : 'https://pkg.freebsd.org/FreeBSD:14:amd64/quarterly'
    case 'pkg_add': return 'https://cdn.openbsd.org/pub/OpenBSD/7.5/packages/amd64/'
    case 'pkgin': return 'https://cdn.netbsd.org/pub/pkgsrc/packages/NetBSD/amd64/10.0/All'
  }
}

/* ---------- per-package-manager install/update/remove ---------- */

function pmInstall(d: DistroSpec, pkg: string): DistroLine[] {
  const ver = fakeVer(pkg)
  switch (d.pm) {
    case 'apt':
      return [
        L('Reading package lists... Done'),
        L('Building dependency tree... Done'),
        L(`Reading state information... Done`),
        L(`The following NEW packages will be installed:`),
        L(`  ${pkg}`, 'ok'),
        L('0 upgraded, 1 newly installed, 0 to remove and 0 not upgraded.'),
        L(`Need to get ${fakeSize(pkg)} of archives.`),
        L(`Get:1 ${repoUrl(d)} ${d.suite}/main amd64 ${pkg} ${ver} [${fakeSize(pkg)}]`),
        L(`Fetched ${fakeSize(pkg)} in 1s (2,190 kB/s)`),
        L(`Selecting previously unselected package ${pkg}.`),
        L(`Setting up ${pkg} (${ver}) ...`, 'ok'),
        L(`Processing triggers for man-db (2.12.0-1) ...`),
      ]
    case 'pacman':
      return [
        L(':: Synchronizing package databases...', 'dim'),
        L(`${d.suite}                  128.4 KiB   1.20 MiB/s 00:00 [######################] 100%`),
        L(`resolving dependencies...`),
        L(`looking for conflicting packages...`),
        L(`Packages (1) ${pkg}-${ver}`, 'ok'),
        L(`Total Installed Size:  ${fakeSize(pkg)}`),
        L(':: Proceed with installation? [Y/n]'),
        L('(1/1) checking keys in keyring                      [######################] 100%'),
        L('(1/1) checking package integrity                    [######################] 100%'),
        L('(1/1) loading package files                         [######################] 100%'),
        L('(1/1) checking for file conflicts                   [######################] 100%'),
        L('(1/1) checking available disk space                 [######################] 100%'),
        L('(1/1) installing ' + pkg, 'ok'),
      ]
    case 'dnf':
      return [
        L('Last metadata expiration check: 0:41:32 ago on ' + new Date().toUTCString() + '.'),
        L('Dependencies resolved.'),
        L('================================================================================'),
        L(` Package         Architecture     Version              Repository          Size`),
        L('================================================================================'),
        L(`Installing:`),
        L(` ${pkg.padEnd(15)} x86_64            ${ver.padEnd(18)} appstream         ${fakeSize(pkg)}`),
        L('Transaction Summary'),
        L('================================================================================'),
        L('Install  1 Package'),
        L(`Installed: ${pkg}-${ver}`, 'ok'),
        L('Complete!', 'ok'),
      ]
    case 'yum':
      return [
        L(`Loaded plugins: fastestmirror, langpacks`),
        L(`Resolving Dependencies`),
        L(`--> Running transaction check`),
        L(`---> Package ${pkg}.x86_64 0:${ver} will be installed`),
        L(`--> Finished Dependency Resolution`),
        L(`Installing : ${pkg}-${ver}.x86_64                              1/1`, 'ok'),
        L(`Verifying  : ${pkg}-${ver}.x86_64                              1/1`),
        L(`Installed:`),
        L(`  ${pkg}.x86_64 0:${ver}`, 'ok'),
        L('Complete!', 'ok'),
      ]
    case 'zypper':
      return [
        L(`Loading repository data...`),
        L(`Reading installed packages...`),
        L(`Resolving package dependencies...`),
        L(`The following NEW package is going to be installed:`),
        L(`  ${pkg}`, 'ok'),
        L(`1 new package to install.`),
        L(`Overall download size: ${fakeSize(pkg)}. After the operation, additional ${fakeSize(pkg)} will be used.`),
        L(`Retrieving package ${pkg}-${ver}.x86_64 (1/1), ${fakeSize(pkg)} [  1.2 MiB/s]`),
        L(`Installing: ${pkg}-${ver} ...[done]`, 'ok'),
      ]
    case 'apk':
      return [
        L(`(1/1) Installing ${pkg} (${ver})`, 'ok'),
        L(`Executing busybox-1.36.1-r19.trigger`),
        L(`Executing ca-certificates-bundle-20240226-r0.trigger`),
        L(`OK: 12 MiB in 48 packages`, 'ok'),
      ]
    case 'emerge':
      return [
        L('Calculating dependencies... done!', 'dim'),
        L('>>> Verifying ebuild manifests'),
        L(`>>> Emerging (1 of 1) app-misc/${pkg}-${ver}::*`),
        L(`>>> Downloading app-misc/${pkg}-${ver}.tar.bz2`),
        L(`>>> Unpacking source...`),
        L(`>>> Compiling source in /var/tmp/portage/app-misc/${pkg}-${ver} ...`),
        L(`>>> Completed installing ${pkg}-${ver} into /var/tmp/portage/...`),
        L(`>>> Installing (1 of 1) app-misc/${pkg}-${ver}`, 'ok'),
        L(`>>> Recording packages in "world"`),
      ]
    case 'pkg':
      return [
        L(`Updating ${d.id} repository catalogue...`),
        L(`${d.id} repository is up to date.`),
        L(`The following 1 package(s) will be affected (of 0 items):`),
        L(``),
        L(`New packages to be INSTALLED:`),
        L(`\t${pkg}: ${ver}`, 'ok'),
        L(``),
        L(`Number of packages to be installed: 1`),
        L(``),
        L(`The process will require ${fakeSize(pkg)} more space.`),
        L(`Installing ${pkg}...`, 'dim'),
        L(`[1/1] Installing ${pkg}-${ver}... done`, 'ok'),
      ]
    case 'pkg_add':
      return [
        L(`quirks-6.147 signed on 2024-03-01T09:12:44Z`),
        L(`${pkg}-${ver}:ok`, 'ok'),
        L(`read database: /usr/local/share/pkg/x86_64: ok`),
      ]
    case 'pkgin':
      return [
        L(`reading local summary...`),
        L(`calculating dependencies... done.`),
        L(``),
        L(`The following packages will be installed:`),
        L(``),
        L(`\t${pkg}-${ver}`, 'ok'),
        L(``),
        L(`1 packages to be installed: ${fakeSize(pkg)} to download`),
        L(`proceed? [Y/n]`),
        L(`downloading ${pkg}-${ver}.tbz...`),
        L(`installing ${pkg}-${ver}.tbz...`, 'ok'),
        L(`pkgin: 1 package has been installed`, 'ok'),
      ]
  }
}

function pmUpdate(d: DistroSpec): DistroLine[] {
  switch (d.pm) {
    case 'apt':
      return [
        L(`Hit:1 ${repoUrl(d)} ${d.suite} InRelease`),
        L(`Get:2 ${repoUrl(d)} ${d.suite}/main amd64 Packages [1,912 kB]`),
        L(`Fetched 1,912 kB in 2s (1,024 kB/s)`),
        L(`Reading package lists... Done`),
        L('All packages are up to date.', 'ok'),
      ]
    case 'pacman':
      return [
        L(':: Synchronizing package databases...'),
        L(` core                 128.4 KiB   1.98 MiB/s 00:00 [######################] 100%`),
        L(` extra                8.3 MiB     3.10 MiB/s 00:01 [######################] 100%`),
        L(':: Starting full system upgrade...'),
        L(' there is nothing to do', 'ok'),
      ]
    case 'dnf':
      return [
        L('Updating and loading repositories:'),
        L(' Fedora 39 - x86_64                     100% |  15.9 KiB/s |  39.0 KiB |  00m02s'),
        L(' Fedora 39 openh264 (From Cisco)        100% |   3.0 KiB/s |   4.0 KiB |  00m01s'),
        L('Updates and new packages are available.', 'ok'),
      ]
    case 'yum':
      return [
        L('Loaded plugins: fastestmirror, langpacks'),
        L('Determining fastest mirrors'),
        L(' * base: mirror.example.org'),
        L('No packages marked for update', 'ok'),
      ]
    case 'zypper':
      return [
        L('Refreshing service \'openSUSE\'.'),
        L('Loading repository data...'),
        L('Retrieving repository \'Main Repository\' metadata ................[done]', 'ok'),
        L('Building repository \'Main Repository\' cache ......................[done]', 'ok'),
        L('All repositories have been refreshed.'),
      ]
    case 'apk':
      return [
        L(`fetch ${repoUrl(d)}/x86_64/APKINDEX.tar.gz`),
        L(`fetch ${repoUrl(d).replace('/main', '/community')}/x86_64/APKINDEX.tar.gz`),
        L('OK: 18184 distinct packages available', 'ok'),
      ]
    case 'emerge':
      return [
        L('>>> Syncing repository \'gentoo\' into \'/var/db/repos/gentoo\'...'),
        L(' * Using keys from /usr/share/openpgp-keys/gentoo-release.asc'),
        L('=== synced  ---  0xc0ffee', 'ok'),
      ]
    case 'pkg':
      return [
        L(`Updating ${d.id} repository catalogue...`),
        L(`${d.id} repository is up to date.`),
        L('All repositories are up to date.', 'ok'),
      ]
    case 'pkg_add':
      return [
        L('pkg_add -u — packages are already at the latest known version', 'ok'),
      ]
    case 'pkgin':
      return [
        L('reading local summary...'),
        L('calculating dependencies... done.'),
        L('nothing to do.', 'ok'),
      ]
  }
}

function pmRemove(d: DistroSpec, pkg: string): DistroLine[] {
  switch (d.pm) {
    case 'apt':
      return [
        L('Reading package lists... Done'),
        L('Building dependency tree... Done'),
        L(`The following packages will be REMOVED:`),
        L(`  ${pkg}`),
        L('0 upgraded, 0 newly installed, 1 to remove and 0 not upgraded.'),
        L(`Removing ${pkg} (${fakeVer(pkg)}) ...`, 'ok'),
      ]
    case 'pacman':
      return [
        L('checking dependencies...'),
        L(`Packages (1) ${pkg}-${fakeVer(pkg)}`),
        L('Total Removed Size:  ' + fakeSize(pkg)),
        L(':: Do you want to remove these packages? [Y/n]'),
        L('(1/1) removing ' + pkg, 'ok'),
      ]
    case 'dnf':
    case 'yum':
      return [
        L('Dependencies resolved.'),
        L(`Removed: ${pkg}-${fakeVer(pkg)}`, 'ok'),
        L('Complete!', 'ok'),
      ]
    case 'zypper':
      return [
        L(`The following package is going to be REMOVED:`),
        L(`  ${pkg}`),
        L(`Removing ${pkg} ...[done]`, 'ok'),
      ]
    case 'apk':
      return [
        L(`(1/1) Purging ${pkg} (${fakeVer(pkg)})`, 'ok'),
        L(`OK: 11 MiB in 47 packages`, 'ok'),
      ]
    case 'emerge':
      return [
        L('Calculating dependencies... done!'),
        L(`>>> Unmerging app-misc/${pkg}-${fakeVer(pkg)} ...`, 'ok'),
        L('Packages installed: 0'),
      ]
    case 'pkg':
      return [
        L(`Deinstallation has been requested for the following 1 packages:`),
        L(`\t${pkg}-${fakeVer(pkg)}`),
        L(`[1/1] Deinstalling ${pkg}-${fakeVer(pkg)}... done`, 'ok'),
      ]
    case 'pkg_add':
      return [L(`pkg_delete: ${pkg}-${fakeVer(pkg)} removed`, 'ok')]
    case 'pkgin':
      return [L(`removing ${pkg}-${fakeVer(pkg)}...`, 'dim'), L('pkgin: 1 package removed', 'ok')]
  }
}

function pmSearch(d: DistroSpec, q: string): DistroLine[] {
  const term = q || 'tool'
  const pkgs = [term, `${term}-dev`, `${term}-extra`]
  switch (d.pm) {
    case 'apt':
      return [
        L('Sorting... Done'),
        L('Full Text Search... Done'),
        ...pkgs.map((p) => L(`${p}/${d.suite} ${fakeVer(p)} amd64\n  ${p} — matching package for "${term}" (simulated)`)),
      ]
    case 'pacman':
      return pkgs.map((p) => L(`${d.suite}/${p} ${fakeVer(p)} [${fakeSize(p)}]\n    ${p} — "${term}" match (simulated)`))
    case 'dnf':
    case 'yum':
      return [
        L(`Last metadata expiration check: 0:02:11 ago.`),
        ...pkgs.map((p) => L(`==== Name Exactly Matched: ${p} ====\n${p} — ${term} package (simulated)`)),
      ]
    case 'zypper':
      return [
        L(`Loading repository data...`),
        L(`S | Name       | Type    | Version     | Arch   | Repository`),
        L(`--+------------+---------+-------------+--------+------------------`),
        ...pkgs.map((p) => L(`  | ${p.padEnd(10)} | package | ${fakeVer(p)} | x86_64 | Main Repository`)),
      ]
    case 'apk':
      return pkgs.map((p) => L(`${p}-${fakeVer(p)}`))
    case 'emerge':
      return [L('[ Results for search key : ' + term + ' ]'), ...pkgs.map((p) => L(` *  app-misc/${p}\n      Latest version available: ${fakeVer(p)}`))]
    case 'pkg':
      return pkgs.map((p) => L(`${p}-${fakeVer(p)}            ${p} (simulated match)`))
    case 'pkg_add':
      return pkgs.map((p) => L(`${p}-${fakeVer(p)}: ${term} tool (simulated)`))
    case 'pkgin':
      return pkgs.map((p) => L(`${p}-${fakeVer(p)}     ${p} (simulated)`))
  }
}

function pmInfo(d: DistroSpec, pkg: string): DistroLine[] {
  const p = pkg || 'hello-world'
  return [
    L(`Package      : ${p}`),
    L(`Version      : ${fakeVer(p)}`),
    L(`Size         : ${fakeSize(p)}`),
    L(`Repository   : ${d.suite}`),
    L(`Description  : ${p} — simulated package entry from the ${d.name} training terminal`),
    L(`Status       : not installed (training simulation — nothing is really installed)`, 'dim'),
  ]
}

/* ---------- systemctl / service / journalctl ---------- */

function svcDesc(svc: string): string {
  const known: Record<string, string> = {
    ssh: 'OpenBSD Secure Shell server', sshd: 'OpenSSH server daemon', nginx: 'A high performance web server',
    apache2: 'The Apache HTTP Server', docker: 'Docker Application Container Engine',
    cron: 'Regular background program processing daemon', sshd2: 'SSH daemon',
    mysql: 'MySQL database server', postgresql: 'PostgreSQL database server',
    firewalld: 'firewalld - dynamic firewall daemon', ufw: 'Uncomplicated firewall',
    networkmanager: 'Network Manager', bluetooth: 'Bluetooth service', cups: 'CUPS scheduler',
  }
  return known[svc] || `${svc} service`
}

function systemctl(d: DistroSpec, verb: string, svc: string): DistroLine[] {
  const s = svc || 'ssh'
  switch (verb) {
    case 'status':
      return [
        L(`● ${s}.service - ${svcDesc(s)}`),
        L(`     Loaded: loaded (/lib/systemd/system/${s}.service; enabled; preset: enabled)`),
        L(`     Active: active (running) since ${new Date().toLocaleTimeString()} ago`),
        L(`       Docs: man:${s}(8)`),
        L(`   Main PID: 1024 (${s})`),
        L(`      Tasks: 3 (limit: 4600)`),
        L(`     Memory: 12.5M (peak: 18.2M)`),
        L(`        CPU: 214ms`),
        L(`     CGroup: /system.slice/${s}.service`),
        L(`             └─1024 /usr/sbin/${s} -D`),
      ]
    case 'start':
    case 'stop':
    case 'restart':
    case 'reload':
      return [
        L(`(no output — systemctl ${verb} succeeded silently)`, 'dim'),
        L(`verify with: systemctl status ${s}`, 'dim'),
      ]
    case 'enable':
      return [L(`Created symlink /etc/systemd/system/multi-user.target.wants/${s}.service → /lib/systemd/system/${s}.service.`, 'ok')]
    case 'disable':
      return [L(`Removed "/etc/systemd/system/multi-user.target.wants/${s}.service".`, 'ok')]
    default:
      return [L(`Unknown operation ${verb}.`, 'err')]
  }
}

function journalctl(d: DistroSpec, svc: string): DistroLine[] {
  const now = new Date()
  const stamp = (offset: number) => new Date(now.getTime() - offset * 1000).toISOString().replace('T', ' ').slice(0, 19)
  const unit = svc || 'sshd'
  return [
    L(`-- Journal entries for ${d.name} (training simulation) --`, 'dim'),
    L(`${stamp(120)} ${d.host} systemd[1]: Starting ${svcDesc(unit)}...`),
    L(`${stamp(119)} ${d.host} ${unit}[892]: Server listening on 0.0.0.0 port 22.`),
    L(`${stamp(64)} ${d.host} ${unit}[892]: Accepted publickey for ${d.user} from 10.0.0.15 port 51422 ssh2: ED25519 SHA256:kF4nT...`),
    L(`${stamp(12)} ${d.host} systemd[1]: ${unit}.service: Deactivated successfully.`),
  ]
}

/* ---------- firewall / network ---------- */

function ufw(sub: string): DistroLine[] {
  const v = sub || 'status'
  if (v === 'enable') return [L('Firewall is active and enabled on system startup', 'ok'), L('Default policy: DENY (incoming), ALLOW (outgoing)')]
  if (v === 'disable') return [L('Firewall stopped and disabled on system startup', 'ok')]
  return [
    L('Status: active', 'ok'),
    L(''),
    L('To                         Action      From'),
    L('--                         ------      ----'),
    L('22/tcp                     ALLOW       Anywhere'),
    L('80/tcp                     ALLOW       Anywhere'),
    L('443/tcp                    ALLOW       Anywhere'),
    L('22/tcp                     ALLOW       Anywhere (v6)'),
  ]
}

function firewalld(sub: string): DistroLine[] {
  const v = sub || '--state'
  if (v === '--state') return [L('running', 'ok')]
  return [
    L('public (active)'),
    L('  target: default'),
    L('  ingress-priority: 0'),
    L('  egress-priority: 0'),
    L('  icmp-block-inversion: no'),
    L('  interfaces: ens33'),
    L('  sources: '),
    L('  services: cockpit dhcpv6-client ssh'),
    L('  ports: 22/tcp 80/tcp 443/tcp'),
    L('  protocols: '),
  ]
}

function ipAddr(d: DistroSpec): DistroLine[] {
  return [
    L('1: lo: <LOOPBACK,UP,LOWER_UP> mtu 65536 qdisc noqueue state UNKNOWN group default qlen 1000'),
    L('    inet 127.0.0.1/8 scope host lo'),
    L('       valid_lft forever preferred_lft forever'),
    L('2: ens33: <BROADCAST,MULTICAST,UP,LOWER_UP> mtu 1500 qdisc fq_codel state UP group default qlen 1000'),
    L('    inet 10.0.0.42/24 brd 10.0.0.255 scope global dynamic ens33'),
    L('       valid_lft 86000sec preferred_lft 86000sec'),
    L('3: docker0: <NO-CARRIER,BROADCAST,MULTICAST,UP> mtu 1500 qdisc noqueue state DOWN group default', ...(d.family === 'bsd' ? [] : [])),
    L('    inet 172.17.0.1/16 brd 172.17.255.255 scope global docker0'),
  ]
}

function ping(target: string): DistroLine[] {
  const t = target || 'redsec.os'
  return [
    L(`PING ${t} (93.184.216.34) 56(84) bytes of data.`),
    L(`64 bytes from ${t}: icmp_seq=1 ttl=56 time=18.4 ms`),
    L(`64 bytes from ${t}: icmp_seq=2 ttl=56 time=17.9 ms`),
    L(`64 bytes from ${t}: icmp_seq=3 ttl=56 time=18.1 ms`),
    L(''),
    L(`--- ${t} ping statistics ---`),
    L('3 packets transmitted, 3 received, 0% packet loss, time 2003ms', 'ok'),
  ]
}

/* ---------- distro-flavoured identity ---------- */

function uname(d: DistroSpec, all: boolean): DistroLine[] {
  if (all) {
    if (d.family === 'linux') {
      return [L(`Linux ${d.host} ${d.kernelTag} #1 SMP PREEMPT_DYNAMIC ${new Date().toDateString()} x86_64 GNU/Linux`)]
    }
    return [L(`${d.kernelTag} GENERIC#${0} amd64`)]
  }
  return [L(d.family === 'linux' ? 'Linux' : 'BSD')]
}

function osRelease(d: DistroSpec): DistroLine[] {
  return d.osRelease.map((l) => L(l))
}

function neofetch(d: DistroSpec): DistroLine[] {
  const art = d.family === 'linux'
    ? [
        '        .--.        ',
        '       |o_o |       ',
        '       |:_/ |       ',
        '      //   \\ \\      ',
        '     (|     | )     ',
        "    /'\\_   _/`\\     ",
        '    \\___)=(___/     ',
      ]
    : [
        '  ____  _____ ___   ',
        ' |  _ \\|  ___/ _ \\  ',
        ' | |_) |  _|| | | | ',
        ' |  _ <|  |_| |_| | ',
        ' |_| \\_\\_|   \\___/  ',
      ]
  const info = [
    `${d.user}@${d.host}`,
    '-----------------',
    `OS: ${d.name} (${d.family === 'linux' ? 'x86_64' : 'amd64'})`,
    `Kernel: ${d.kernelTag}`,
    `Shell: redsec-sh (training bridge)`,
    `Terminal: REDSEC Term X`,
    `CPU: REDSEC Virtual Core (8)`,
    `Memory: 1482MiB / 4096MiB`,
    `Packages: simulated · ${d.pmLabel}`,
  ]
  const lines: DistroLine[] = []
  for (let i = 0; i < Math.max(art.length, info.length); i++) {
    lines.push(L(`${(art[i] || '                   ').padEnd(22)}${info[i] || ''}`))
  }
  lines.push(L(''))
  lines.push(L('(training simulation — REDSEC native OS, not a real Linux/BSD install)', 'dim'))
  return lines
}

/* ---------- security training tools (kali/parrot flavour) ---------- */

function nmap(target: string): DistroLine[] {
  const t = /^[a-z0-9.\-]{1,60}$/i.test(target) ? target : 'localhost'
  return [
    L(`Starting Nmap 7.94SVN ( https://nmap.org ) at ${new Date().toLocaleTimeString()}`),
    L(`Nmap scan report for ${t} (10.0.0.42)`),
    L(`Host is up (0.00042s latency).`),
    L(''),
    L('PORT     STATE  SERVICE'),
    L('22/tcp   open   ssh'),
    L('80/tcp   open   http'),
    L('443/tcp  open   https'),
    L('3389/tcp closed ms-wbt-server'),
    L(''),
    L('Nmap done: 1 IP address (1 host up) scanned in 0.86 seconds', 'ok'),
    L('(training simulation — loopback only, no real network packets are sent)', 'dim'),
  ]
}

function toolStub(tool: string): DistroLine[] {
  const lines: Record<string, string[]> = {
    msfconsole: [
      '       =[ metasploit v6.4.8-dev                          ]',
      '+ -- --=[ 2400 exploits - 1250 auxiliary - 420 payloads   ]',
      '+ -- --=[ training bridge: run `msfconsole -h` for usage  ]',
      'msf6 > (simulated console — type `help` inside a real install to learn the commands)',
    ],
    john: ['John the Ripper 1.9.0-jumbo-1 [linux-amd64 SSE2]', 'Usage: john [OPTIONS] [PASSWORD-FILES]', '--wordlist=FILE   --rules   --format=NAME', '(training stub — no cracking performed here)'],
    hashcat: ['hashcat (v6.2.6) starting in benchmark mode (training)', 'Hash.Mode: 0 (MD5)', 'Speed.#1.........:  1234.5 MH/s (simulated)', 'Use `hashcat -h` to explore all options.'],
    hydra: ['Hydra v9.5 (c) 2023 by van Hauser — training stub', 'Syntax: hydra [-l login|-L file] [-p pass|-P file] [host] [service]', 'Simulated output only — nothing is launched against real hosts.'],
    nikto: ['- Nikto v2.5.0 — training stub', 'Usage: nikto -h <host> -p <ports>', 'Simulated: scan would enumerate server banner, interesting files, misconfigurations.'],
    gobuster: ['Gobuster v3.6.0 — training stub', 'Usage: gobuster dir -u http://target -w wordlist.txt', 'Simulated only.'],
    sqlmap: ['sqlmap 1.8.2 — training stub', 'Usage: sqlmap -u "http://target/page?id=1" --batch', 'Simulated: parameters would be tested for injection (training only).'],
    'aircrack-ng': ['Aircrack-ng 1.7 — training stub', 'Usage: aircrack-ng -w wordlist.cap capture.cap', 'Simulated: requires monitor-mode traffic which this simulator does not generate.'],
    wireshark: ['Wireshark 4.2.2 — training stub', 'The GUI capture tool cannot render here; try `tshark -h` in a real install.', 'Simulated banner only.'],
    burpsuite: ['Burp Suite Community — training stub', 'The GUI suite cannot render in Term X; explore the proxy/repeater concepts in a real install.'],
    metasploit: toolStubLinesFallback('msfconsole'),
  }
  return (lines[tool] || ['(training stub)']).map((t) => L(t))
}

function toolStubLinesFallback(tool: string): string[] {
  return [`(training stub for ${tool})`]
}

/* ---------- dispatcher ---------- */

const SVC = /^[\w.\-@]{1,60}$/

/**
 * Emulate one command line inside a distro context.
 * Returns the output lines, or null when the command is NOT part of the
 * simulated environment (caller falls through to the native REDSEC shell).
 */
export function emulateDistro(d: DistroSpec, cmdline: string, flags: { firstRun: boolean }): DistroLine[] | null {
  const cmd = cmdline.trim().replace(/\s+/g, ' ')
  if (!cmd) return []
  const out: DistroLine[] = []
  if (flags.firstRun) {
    out.push(L(`┌─[ ${d.name} · training terminal (simulated — REDSEC native OS) ]─┐`, 'head'))
    out.push(L(`│ package manager: ${d.pmLabel} · kernel: ${d.kernelTag}`))
    out.push(L(`│ REDSEC commands still work · \`distro off\` returns to the native shell`, 'dim'))
    out.push(L('└' + '─'.repeat(64) + '┘', 'head'))
  }

  const [name0, ...rest] = cmd.split(' ')
  const name = name0.toLowerCase()
  const args = rest
  const arg0 = (args[0] || '').toLowerCase()
  const pkg = pickPkg(args)

  /* package managers */
  const pm = d.pm
  const isPm = name === pm || (pm === 'apt' && (name === 'apt-get' || name === 'dpkg')) || (pm === 'yum' && name === 'dnf') || (pm === 'dnf' && name === 'yum') || (pm === 'pacman' && (name === 'yay' || name === 'paru')) || (pm === 'pkg_add' && name === 'pkg_delete') || (pm === 'pkg' && name === 'pkg-static')
  if (isPm) {
    const sub = arg0
    const subArgs = args.slice(1)
    const pkgName = pickPkg(subArgs)
    if (pm === 'pacman') {
      /* pacman flags are case-sensitive (-S install, -Syu sync+upgrade, -Ss search, -R remove, -Q query) */
      const flagsStr = (args[0] || '').startsWith('-') ? args[0] : ''
      if (flagsStr.includes('R')) return [...out, ...pmRemove(d, pkgName)]
      if (flagsStr.includes('S') && flagsStr.includes('s')) return [...out, ...pmSearch(d, pkgName)]
      if (flagsStr.includes('S') && (flagsStr.includes('u') || flagsStr.includes('y'))) return [...out, ...pmUpdate(d)]
      if (flagsStr.includes('S')) return [...out, ...pmInstall(d, pkgName)]
      if (flagsStr.includes('Q')) return [...out, L('bash-completion 2.63.0', 'out'), L('coreutils 9.4-2', 'out'), L(`${pkgName || 'bash'} (installed — simulated)`, 'ok')]
      return [...out, L('usage: pacman <operation> [...] — try -Syu, -S <pkg>, -R <pkg>, -Ss <term>, -Q', 'dim')]
    }
    if (pm === 'apt' && name === 'dpkg') {
      return [...out, L(`ii  ${pkg}  ${fakeVer(pkg)}  amd64  ${pkg} — simulated dpkg record`, 'ok')]
    }
    switch (sub) {
      case 'install':
        return [...out, ...pmInstall(d, pkgName)]
      case 'update':
        return [...out, ...pmUpdate(d)]
      case 'upgrade':
      case 'full-upgrade':
      case 'dist-upgrade':
        return [...out, ...pmUpdate(d)]
      case 'remove':
      case 'purge':
      case 'autoremove':
        return [...out, ...pmRemove(d, pkgName)]
      case 'search':
        return [...out, ...pmSearch(d, subArgs.join(' '))]
      case 'info':
      case 'show':
      case 'list':
        return [...out, ...pmInfo(d, subArgs.filter((a) => !/^-/.test(a))[0] || '')]
      default:
        /* pkg_add syntax has no verb: `pkg_add <pkg>` installs directly (and `-u` updates) */
        if (pm === 'pkg_add') {
          if (sub.startsWith('-u')) return [...out, ...pmUpdate(d)]
          return [...out, ...pmInstall(d, pkg)]
        }
        return [...out, L(`${name}: unknown operation '${sub}' — try install | update | upgrade | remove | search | info`, 'err')]
    }
  }

  /* identity */
  if (name === 'uname') {
    const all = args.some((a) => a === '-a' || a === '--all')
    return [...out, ...uname(d, all)]
  }
  if (name === 'cat' && args.join(' ').includes('os-release')) return [...out, ...osRelease(d)]
  if (name === 'lsb_release') return [...out, L('Distributor ID:\t' + d.name), L('Description:\t' + d.name), L('Release:\t' + (d.osRelease.find((x) => x.includes('VERSION="'))?.match(/"([^"]+)"/)?.[1] || d.suite)), L('Codename:\t' + d.suite)]
  if (name === 'whoami') return [...out, L(d.user, 'ok')]
  if (name === 'id') return [...out, L(`uid=1000(${d.user}) gid=1000(${d.user}) groups=1000(${d.user}),27(sudo)`)]
  if (name === 'hostname') return [...out, L(d.host, 'ok')]
  if (name === 'uptime') return [L(` ${new Date().toLocaleTimeString()}  up 1:23,  1 user,  load average: 0.31, 0.42, 0.37`)]
  if (name === 'ping') return [...out, ...ping(args.find((a) => !a.startsWith('-')) || '')]

  /* systemd / service */
  if (name === 'systemctl') {
    const verb = arg0 || 'status'
    const svc = args[1] || ''
    if (verb === 'list-units' || verb === 'list-unit-files') return [...out, L('UNIT                        LOAD   ACTIVE   SUB     DESCRIPTION'), L('sshd.service                loaded active   running OpenBSD Secure Shell server'), L('docker.service              loaded active   running Docker Application Container Engine'), L('cron.service                loaded active   running Regular background program processing daemon')]
    if (!SVC.test(svc) && verb !== 'list-units' && verb !== 'list-unit-files') return [...out, L('systemctl: missing/invalid unit name — try `systemctl status ssh`', 'err')]
    return [...out, ...systemctl(d, verb, svc)]
  }
  if (name === 'service') {
    const svc = args[0] || ''
    const verb = (args[1] || 'status').toLowerCase()
    if (!SVC.test(svc)) return [...out, L('usage: service <unit> <status|start|stop|restart>', 'err')]
    if (verb === 'status') return [...out, ...systemctl(d, 'status', svc)]
    return [...out, ...systemctl(d, verb, svc)]
  }
  if (name === 'journalctl') {
    const u = args.indexOf('-u')
    const svc = u >= 0 ? args[u + 1] || '' : 'sshd'
    return [...out, ...journalctl(d, svc)]
  }

  /* firewall / network */
  if (name === 'ufw') return [...out, ...ufw(arg0)]
  if (name === 'firewall-cmd') return [...out, ...firewalld(args[0] || '')]
  if (name === 'ip' && (arg0 === 'a' || arg0 === 'addr')) return [...out, ...ipAddr(d)]
  if (name === 'ifconfig') return [...out, ...ipAddr(d)]

  /* fetch / info tools */
  if (name === 'neofetch' || name === 'fastfetch') return [...out, ...neofetch(d)]
  if (name === 'apt' || name === 'brew') return [...out, L(`${name}: not available on ${d.name} (training terminal uses ${d.pmLabel})`, 'err')]

  /* security training tools */
  if (name === 'nmap') return [...out, ...nmap(args.filter((a) => !a.startsWith('-'))[0] || '')]
  const STUBS = ['msfconsole', 'metasploit', 'john', 'hashcat', 'hydra', 'nikto', 'gobuster', 'sqlmap', 'aircrack-ng', 'wireshark', 'burpsuite']
  if (STUBS.includes(name)) return [...out, ...toolStub(name === 'metasploit' ? 'msfconsole' : name)]

  /* help for the distro itself */
  if (name === 'help-linux' || name === 'help-bsd') {
    return [...out, L(`training commands of ${d.name}:`, 'head'), ...d.osRelease.map((x) => L('  ' + x, 'dim'))]
  }

  return null /* not emulated — fall through to REDSEC shell */
}
