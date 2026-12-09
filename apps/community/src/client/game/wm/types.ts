/** Judgment grades, best to worst. `miss` is terminal and breaks the combo. */
export type Judgment = 'critical' | 'perfect' | 'great' | 'good' | 'miss';

/** What a finished run earned, best to worst. */
export type ClearType = 'AP+' | 'AP' | 'FC+' | 'FC' | 'CLEAR' | 'FAILED';
