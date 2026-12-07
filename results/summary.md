| target | mode | n | job s (median, min-max) | queue s (median) | install | lint+types | test | image | cost per run |
|---|---|---|---|---|---|---|---|---|---|
| ddbench-1c2g | cold | 10 | 140 (123-182) | 1 | 10 | 40 | 23 | 40.5 | $0.0007 busy time |
| ddbench-1c2g | warm | 10 | 96 (86-148) | 2 | 6 | 41.5 | 23 | 13 | $0.0005 busy time |
| ddbench-2c4g | cold | 10 | 99 (96-103) | 1.5 | 7 | 25 | 23.5 | 28 | $0.0010 busy time |
| ddbench-2c4g | warm | 10 | 73.5 (70-147) | 1.5 | 5 | 25 | 23.5 | 9.5 | $0.0007 busy time |
| ddbench-2c4g-intel | cold | 10 | 151.5 (130-178) | 2 | 13.5 | 40.5 | 27 | 43 | $0.0018 busy time |
| ddbench-2c4g-intel | warm | 9 | 103 (92-120) | 1 | 8 | 37 | 31 | 15 | $0.0012 busy time |
| ddbench-4c8g | cold | 10 | 71.5 (69-78) | 1.5 | 6 | 18 | 10 | 21.5 | $0.0014 busy time |
| ddbench-4c8g | warm | 10 | 49.5 (47-56) | 1.5 | 4 | 18.5 | 11 | 7 | $0.0010 busy time |
| ddbench-fresh | cold | 3 | 96 (94-98) | 193 | 8 | 25 | 21 | 28 | $0.0010 busy time |
| hosted | cold | 10 | 51.5 (39-58) | 3 | 3.5 | 12 | 8 | 18.5 | $0.0060 mean (1-1 billed min) |
| hosted | warm | 10 | 72.5 (65-82) | 2 | 4.5 | 13.5 | 8.5 | 25 | $0.0120 mean (2-2 billed min) |

| fresh droplet run | create to active s | create to job start s | job s | droplet lifetime s | droplet cost |
|---|---|---|---|---|---|
| fresh1-1796661806 | 26.7 | 192.9 | 96 | 301.1 | $0.0100 |
| fresh2-1796662111 | 25.2 | 188.9 | 98 | 298.9 | $0.0100 |
| fresh3-1796662413 | 25.7 | 207.9 | 95 | 311.5 | $0.0100 |

Break-even basis: hosted cold, $0.006 per run

| droplet | $/month | break-even runs/month (no allowance) | (Free plan $12 included) | (Team $18 included) | capacity runs/month, warm job + JIT turnaround, one at a time |
|---|---|---|---|---|---|
| ddbench-1c2g | 12 | 2000 | 4000 | 5000 | 25041 |
| ddbench-2c4g | 24 | 4000 | 6000 | 7000 | 31695 |
| ddbench-2c4g-intel | 28 | 4667 | 6667 | 7667 | 23111 |
| ddbench-4c8g | 48 | 8000 | 10000 | 11000 | 45167 |

JIT turnaround ddbench-1c2g: median 7.5 s (6.9-10.6, n=21)
JIT turnaround ddbench-2c4g: median 8.3 s (7.4-10.7, n=27)
JIT turnaround ddbench-2c4g-intel: median 9.2 s (8.2-10.9, n=20)
JIT turnaround ddbench-4c8g: median 7.9 s (7.2-8.9, n=21)
Burst hosted cold 1796663459: queue s 2, 2, 3, 3, 3; first created to last done 79 s
Burst ddbench-2c4g warm 1796664023: queue s 1, 79, 160, 239, 323; first created to last done 406 s

Excluded: 9 (workflow test run, cache priming run, conclusion failure)
