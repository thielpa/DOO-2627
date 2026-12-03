/**
 * Specification (GoF): a rule held as an object, so it can be checked, combined and stored (a
 * badge's rule is saved as JSON). Besides the yes/no answer, it reports how far along a candidate is.
 */
export interface Specification<T> {
  isSatisfiedBy(candidate: T): boolean;
  /** How close the candidate is to satisfying the rule, from 0 (not at all) to 1 (satisfied). */
  progress(candidate: T): number;
}
